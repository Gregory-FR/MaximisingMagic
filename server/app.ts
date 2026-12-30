import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import express, { type NextFunction, type Request, type Response } from 'express'
import type { User } from '../shared/types.ts'
import { logIn, logOut, signUp, userForToken } from './auth.ts'
import { addDeck, archiveDeck, listDecks } from './decks.ts'
import { HttpError } from './errors.ts'
import * as games from './games.ts'
import { attachLive, broadcast } from './live.ts'

const DIST = fileURLToPath(new URL('../dist', import.meta.url))

/** Slows down password guessing: 30 sign-in attempts per address per 10 minutes. */
function authLimit() {
  let counts = new Map<string, number>()
  setInterval(() => { counts = new Map() }, 10 * 60_000).unref()
  return (req: Request, _res: Response, next: NextFunction) => {
    const count = (counts.get(req.ip ?? '') ?? 0) + 1
    counts.set(req.ip ?? '', count)
    if (count > 30) throw new HttpError(429, 'Too many attempts. Wait a few minutes.')
    next()
  }
}

const bearer = (req: Request) => req.headers.authorization?.replace(/^Bearer /, '') ?? ''
const me = (res: Response) => res.locals.user as User

export function buildServer() {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', 1)
  app.use(express.json({ limit: '16kb' }))

  // The Android app calls from its own origin. Auth is a bearer token rather
  // than a cookie, so allowing any origin does not expose signed-in users.
  app.use('/api', (req, res, next) => {
    res.set({
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE',
      'Access-Control-Max-Age': '86400',
      'Cache-Control': 'no-store',
    })
    if (req.method === 'OPTIONS') { res.sendStatus(204); return }
    next()
  })

  app.get('/api/health', (_req, res) => { res.json({ ok: true }) })
  const limit = authLimit()
  app.post('/api/signup', limit, async (req, res) => { res.json(await signUp(req.body)) })
  app.post('/api/login', limit, async (req, res) => { res.json(await logIn(req.body)) })

  const api = express.Router()
  api.use(async (req, res, next) => {
    const user = await userForToken(bearer(req))
    if (!user) throw new HttpError(401, 'Please log in again.')
    res.locals.user = user
    next()
  })
  api.post('/logout', async (req, res) => { await logOut(bearer(req)); res.sendStatus(204) })

  api.get('/decks', async (_req, res) => { res.json(await listDecks(me(res).id)) })
  api.post('/decks', async (req, res) => { res.json(await addDeck(me(res).id, req.body)) })
  api.delete('/decks/:id', async (req, res) => { await archiveDeck(me(res).id, req.params.id); res.sendStatus(204) })

  api.get('/stats', async (_req, res) => { res.json(await games.getStats(me(res).id)) })

  api.get('/history', async (req, res) => {
    res.json(await games.getHistory(me(res).id, Number(req.query.before) || Number.MAX_SAFE_INTEGER))
  })
  api.get('/games/current', async (_req, res) => { res.json(await games.currentGame(me(res).id)) })
  api.post('/games', async (req, res) => {
    const { game, replaced } = await games.hostGame(me(res).id, req.body)
    await Promise.all(replaced.map(broadcast))
    res.json(game)
  })
  api.post('/games/join', async (req, res) => {
    const game = await games.joinGame(me(res).id, req.body)
    await broadcast(game.id)
    res.json(game)
  })

  type Action = (userId: string, gameId: string, body: unknown) => Promise<void>
  const action = (run: Action) => async (req: Request<{ id: string }>, res: Response) => {
    await run(me(res).id, req.params.id, req.body)
    await broadcast(req.params.id)
    res.sendStatus(204)
  }
  api.post('/games/:id/leave', action(games.leaveGame))
  api.post('/games/:id/start', async (req, res) => {
    const game = await games.startGame(me(res).id, req.params.id)
    res.json(game)
    await broadcast(game.id)
  })
  api.put('/games/:id/result', action(games.recordResult))
  api.put('/games/:id/turn', action(games.recordTurn))
  api.use(() => { throw new HttpError(404, 'Not found.') })
  app.use('/api', api)

  if (existsSync(DIST)) {
    app.use('/assets', express.static(`${DIST}/assets`, { immutable: true, maxAge: '1y', fallthrough: false }))
    app.use(express.static(DIST))
    // Everything else, such as /join/ABC123, is the app itself.
    app.get('/{*path}', (_req, res) => { res.sendFile('index.html', { root: DIST }) })
  }

  app.use((error: Error & { status?: number }, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error)
    if (error instanceof HttpError) { res.status(error.status).json({ error: error.message }); return }
    const status = error.status && error.status < 500 ? error.status : 500
    if (status === 500) console.error(error)
    res.status(status).json({ error: status === 500 ? 'Something went wrong. Try again.' : 'Bad request.' })
  })

  const server = createServer(app)
  attachLive(server)
  return server
}
