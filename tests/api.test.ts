import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import WebSocket from 'ws'
import { HISTORY_PAGE, isOut, type Deck, type Game, type GameResult, type PastGame, type Stats, type User } from '../shared/types.ts'

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'memory:'
const { buildServer } = await import('../server/app.ts')
const { LIMITS } = await import('../server/limits.ts')
const { db } = await import('../server/db.ts')
const server = buildServer()
let base = ''

before(async () => {
  await new Promise<void>((done) => server.listen(0, done))
  base = `localhost:${(server.address() as AddressInfo).port}`
})
after(async () => { server.closeAllConnections(); server.close(); await db.close(); setTimeout(() => process.exit(), 200).unref() })

async function call(token: string, method: string, path: string, body?: unknown) {
  const res = await fetch(`http://${base}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : null }
}

async function player(username: string) {
  const { body } = await call('', 'POST', '/signup', { username, password: 'correct horse' })
  const { token, user } = body as { token: string; user: User }
  const deck: Deck = (await call(token, 'POST', '/decks', { commander: { name: `${username}'s commander` } })).body
  return { token, id: user.id, deckId: deck.id }
}

async function table(prefix: string, size: number) {
  const players = await Promise.all(Array.from({ length: size }, (_, i) => player(`${prefix}${i}`)))
  const [host, ...guests] = players
  const game: Game = (await call(host.token, 'POST', '/games', { deckId: host.deckId, startingLife: 40 })).body
  for (const g of guests) {
    assert.equal((await call(g.token, 'POST', '/games/join', { code: game.code.toLowerCase(), deckId: g.deckId })).status, 200)
  }
  return { players, host, guests, game }
}

const win = (winnerId: string | null, extra: Partial<GameResult> = {}): GameResult =>
  ({ winnerId, finalTurn: null, finishedAt: Date.now(), ...extra })
const send = async (who: { token: string }, gameId: string, result: unknown) =>
  (await call(who.token, 'PUT', `/games/${gameId}/result`, result)).status
const history = async (who: { token: string }, query = ''): Promise<PastGame[]> =>
  (await call(who.token, 'GET', `/history${query}`)).body

test('accounts: duplicate names, wrong passwords and missing tokens are refused', async () => {
  await player('Jace')
  assert.equal((await call('', 'POST', '/signup', { username: 'jace', password: 'correct horse' })).status, 409)
  assert.equal((await call('', 'POST', '/login', { username: 'Jace', password: 'wrong horse' })).status, 401)
  const login = await call('', 'POST', '/login', { username: 'JACE', password: 'correct horse' })
  assert.equal(login.status, 200)
  assert.equal((await call('', 'GET', '/decks')).status, 401)
  await call(login.body.token, 'POST', '/logout')
  assert.equal((await call(login.body.token, 'GET', '/decks')).status, 401)
})

async function logIn(username: string, password: string, address: string) {
  const res = await fetch(`http://${base}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': address },
    body: JSON.stringify({ username, password }),
  })
  return res.status
}

test('sign-in: a whole venue can sign up and log in from one address', async () => {
  const names = Array.from({ length: 60 }, (_, i) => `venue${i}`)
  await Promise.all(names.map(player))
  const statuses = await Promise.all(names.map((name) => logIn(name, 'correct horse', '10.0.0.1')))
  assert.deepEqual([...new Set(statuses)], [200])
})

test('sign-in: guessing one account is stopped without affecting anyone else', async () => {
  await player('Target')
  await player('Neighbour')
  const guesses = await Promise.all(Array.from({ length: 30 }, (_, i) =>
    logIn(i % 2 ? 'target' : 'TARGET', `guess number ${i}`, '10.0.0.2')))
  assert.equal(guesses.filter((s) => s === 401).length, LIMITS.guessesFromOnePlace)
  assert.equal(guesses.filter((s) => s === 429).length, 30 - LIMITS.guessesFromOnePlace)
  assert.equal(await logIn('Target', 'correct horse', '10.0.0.2'), 429)
  assert.equal(await logIn('Neighbour', 'correct horse', '10.0.0.2'), 200)
  assert.equal(await logIn('Target', 'correct horse', '10.0.0.3'), 200)
})

test('sign-in: guessing one account from many addresses is stopped too', async () => {
  await player('Popular')
  const guesses = await Promise.all(Array.from({ length: LIMITS.guessesPerAccount + 20 }, (_, i) =>
    logIn('Popular', 'wrong password', `10.1.0.${i}`)))
  assert.equal(guesses.filter((s) => s === 429).length, 20)
})

test('decks: only Scryfall images, and only your own decks', async () => {
  const a = await player('deckA'), b = await player('deckB')
  const bad = await call(a.token, 'POST', '/decks', { commander: { name: 'X', image: 'https://evil.example/x.png' } })
  assert.equal(bad.status, 400)
  assert.equal((await call(a.token, 'POST', '/games', { deckId: b.deckId, startingLife: 40 })).status, 400)
})

test('a full game: join, start, one result from the hub, history for everyone', async () => {
  const { host, guests, game } = await table('full', 4)
  const socket = new WebSocket(`ws://${base}/live`)
  const seen: Game[] = []
  socket.on('open', () => socket.send(JSON.stringify({ token: guests[0].token, gameId: game.id })))
  socket.on('message', (data) => seen.push(JSON.parse(String(data))))
  const until = async (check: (g: Game) => boolean) => {
    for (let i = 0; i < 100; i++) {
      if (seen.some(check)) return
      await new Promise((r) => setTimeout(r, 20))
    }
    assert.fail('live update never arrived')
  }
  await until((g) => g.status === 'lobby' && g.players.length === 4)

  assert.equal(await send(host, game.id, win(host.id)), 409)
  assert.equal((await call(guests[0].token, 'POST', `/games/${game.id}/start`)).status, 403)
  const started = await call(host.token, 'POST', `/games/${game.id}/start`)
  assert.equal(started.body.players.length, 4)
  assert.equal((await call(host.token, 'POST', `/games/${game.id}/start`)).status, 200)
  await until((g) => g.status === 'active')

  const late = await player('late')
  assert.equal((await call(late.token, 'POST', '/games/join', { code: game.code, deckId: late.deckId })).status, 409)

  const turn = async (who: { token: string }, value: unknown) =>
    (await call(who.token, 'PUT', `/games/${game.id}/turn`, { turn: value })).status
  assert.equal(await turn(host, 9), 409)
  assert.equal(await send(guests[0], game.id, win(guests[0].id)), 403)
  assert.equal(await send(host, game.id, win(late.id)), 400)
  assert.equal(await send(host, game.id, win(guests[0].id, { finalTurn: 0 })), 400)
  assert.equal(await send(host, game.id, {}), 400)
  assert.equal(await send(host, game.id, win(guests[0].id)), 204)
  await until((g) => g.status === 'finished' && g.winnerId === guests[0].id && g.finalTurn === null)
  assert.equal(await turn(guests[1], 9), 403)
  assert.equal(await turn(guests[0], 0), 400)
  assert.equal(await turn(guests[0], 9), 204)
  await until((g) => g.finalTurn === 9)
  socket.close()

  for (const who of [host, ...guests]) {
    const [past, ...rest] = await history(who)
    assert.equal(rest.length, 0)
    assert.equal(past.finalTurn, 9)
    assert.equal(past.winnerId, guests[0].id)
    assert.deepEqual(past.players.map((p) => [p.username, p.deckName]),
      [0, 1, 2, 3].map((n) => [`full${n}`, `full${n}'s commander`]))
  }
  assert.deepEqual(await history(late), [])

  const stats: Stats = (await call(host.token, 'GET', '/stats')).body
  assert.equal(stats.standings.length, 4)
  assert.deepEqual([stats.standings[0].username, stats.standings[0].wins, stats.standings[0].games], ['full1', 1, 1])
  assert.deepEqual([stats.decks[0].games, stats.decks[0].wins], [1, 0])
  const stranger: Stats = (await call(late.token, 'GET', '/stats')).body
  assert.deepEqual(stranger.standings.map((s) => [s.username, s.games]), [['late', 0]])
})

test('resending a result never records a game twice or changes the winner', async () => {
  const { host, guests, game } = await table('resend', 2)
  await call(host.token, 'POST', `/games/${game.id}/start`)
  const result = win(host.id)
  const statuses = await Promise.all(Array.from({ length: 5 }, () => send(host, game.id, result)))
  assert.deepEqual(statuses, [204, 204, 204, 204, 204])
  assert.equal(await send(host, game.id, { ...result, finalTurn: 7 }), 204)
  assert.equal(await send(host, game.id, result), 204)
  assert.equal(await send(host, game.id, win(guests[0].id)), 409)
  const past = await history(guests[0])
  assert.deepEqual(past.map((g) => [g.winnerId, g.finalTurn]), [[host.id, 7]])
})

test('a late result still counts after its host has moved on, at a sensible time', async () => {
  const { host, game } = await table('tardy', 2)
  await call(host.token, 'POST', `/games/${game.id}/start`)
  await call(host.token, 'POST', '/games', { deckId: host.deckId, startingLife: 40 })
  assert.equal(await send(host, game.id, win(host.id, { finishedAt: Date.now() + 1e12 })), 204)
  const [past] = await history(host)
  assert.ok(past.finishedAt <= Date.now())
})

test('draws and abandoned games give nobody a win', async () => {
  const { host, game } = await table('draw', 2)
  await call(host.token, 'POST', `/games/${game.id}/start`)
  assert.equal(await send(host, game.id, win(null)), 204)
  const next: Game = (await call(host.token, 'POST', '/games', { deckId: host.deckId, startingLife: 40 })).body
  await call(host.token, 'POST', `/games/${next.id}/leave`)
  const { standings }: Stats = (await call(host.token, 'GET', '/stats')).body
  assert.deepEqual(standings.map((s) => [s.games, s.wins]), [[1, 0], [1, 0]])
  assert.equal((await call(host.token, 'GET', '/games/current')).body, null)
})

test('history comes in pages, newest first', async () => {
  const { host, guests: [guest] } = await table('pages', 2)
  for (let i = 0; i < HISTORY_PAGE + 2; i++) {
    const game: Game = (await call(host.token, 'POST', '/games', { deckId: host.deckId, startingLife: 40 })).body
    await call(guest.token, 'POST', '/games/join', { code: game.code, deckId: guest.deckId })
    await call(host.token, 'POST', `/games/${game.id}/start`)
    await send(host, game.id, win(host.id, { finalTurn: i + 1 }))
  }
  const first = await history(guest)
  const second = await history(guest, `?before=${first.at(-1)!.finishedAt}`)
  assert.deepEqual([...first, ...second].map((g) => g.finalTurn), Array.from({ length: HISTORY_PAGE + 2 }, (_, i) => HISTORY_PAGE + 2 - i))
})

test('a table cannot be overfilled by simultaneous scans', async () => {
  const { game } = await table('crowd', 3)
  const extra = await Promise.all(['x1', 'x2', 'x3'].map(player))
  const results = await Promise.all(extra.map((p) =>
    call(p.token, 'POST', '/games/join', { code: game.code, deckId: p.deckId })))
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409])
})

test('hosting twice at once leaves exactly one open game', async () => {
  const host = await player('doubletap')
  const results = await Promise.all(Array.from({ length: 6 }, () =>
    call(host.token, 'POST', '/games', { deckId: host.deckId, startingLife: 40 })))
  assert.deepEqual(results.map((r) => r.status), [200, 200, 200, 200, 200, 200])
  const open = await db.query(`SELECT id FROM games WHERE host_id = $1 AND status = 'lobby'`, [host.id])
  assert.equal(open.length, 1)
})

test('joining and leaving while the host starts never changes a started game', async () => {
  await Promise.all(Array.from({ length: 8 }, async (_, n) => {
    const { host, guests, game } = await table(`race${n}x`, 3)
    const extra = await player(`race${n}extra`)
    const [start, join, leave] = await Promise.all([
      call(host.token, 'POST', `/games/${game.id}/start`),
      call(extra.token, 'POST', '/games/join', { code: game.code, deckId: extra.deckId }),
      call(guests[0].token, 'POST', `/games/${game.id}/leave`),
    ])
    assert.equal(start.status, 200)
    const seated = (start.body as Game).players.map((p) => p.userId)
    assert.equal(seated.includes(extra.id), join.status === 200)
    assert.equal(seated.includes(guests[0].id), leave.status !== 204)
  }))
})

test('two different results at once: one is kept and the other refused', async () => {
  const { host, guests, game } = await table('clash', 2)
  await call(host.token, 'POST', `/games/${game.id}/start`)
  const statuses = await Promise.all([send(host, game.id, win(host.id)), send(host, game.id, win(guests[0].id))])
  assert.deepEqual([...statuses].sort(), [204, 409])
  assert.equal((await history(host))[0].winnerId, statuses[0] === 204 ? host.id : guests[0].id)
})

test('the database itself refuses impossible records', async () => {
  const { host, guests, game } = await table('rules', 2)
  await call(host.token, 'POST', `/games/${game.id}/start`)
  const outsider = await player('outsider')
  const finish = (winner: string) => db.query(
    `UPDATE games SET status = 'finished', winner_id = $1, finished_at = now() + interval '1 minute' WHERE id = $2`, [winner, game.id])
  await assert.rejects(finish(outsider.id), /games_winner_played/)
  await assert.rejects(db.query('UPDATE game_players SET deck_id = $1 WHERE game_id = $2 AND user_id = $3',
    [outsider.deckId, game.id, guests[0].id]), /foreign key/)
  await assert.rejects(db.query('UPDATE games SET winner_id = $1 WHERE id = $2', [host.id, game.id]), /check constraint/)
})

test('malformed ids and text are refused politely', async () => {
  const { token, deckId } = await player('garbage')
  assert.equal((await call(token, 'POST', '/games/nonsense/start')).status, 404)
  assert.equal((await call(token, 'POST', '/games', { deckId: 'nonsense', startingLife: 40 })).status, 400)
  assert.equal((await call(token, 'POST', '/games/join', { code: 'ABC\0EF', deckId })).status, 404)
  assert.equal((await call(token, 'POST', '/decks', { commander: { name: 'a\0b' } })).status, 400)
  assert.equal((await call(token, 'DELETE', '/decks/nonsense')).status, 204)
  assert.equal((await call(token, 'GET', '/history?before=1e300')).status, 200)
  assert.equal((await call('', 'POST', '/login', { username: 'a\0b', password: 'correct horse' })).status, 400)
})

test('guests can leave the lobby, and strangers cannot see a game', async () => {
  const { host, guests, game } = await table('leave', 3)
  assert.equal((await call(guests[0].token, 'POST', `/games/${game.id}/leave`)).status, 204)
  assert.equal((await call(guests[0].token, 'POST', `/games/${game.id}/leave`)).status, 404)
  const current: Game = (await call(host.token, 'GET', '/games/current')).body
  assert.equal(current.players.length, 2)
})

test('a player is out at 0 life, 10 poison or 21 damage from a single commander', () => {
  const fine = { life: 1, poison: 9, commanderDamage: { a: 20, b: 20 } }
  assert.equal(isOut(fine), false)
  assert.equal(isOut({ ...fine, life: 0 }), true)
  assert.equal(isOut({ ...fine, poison: 10 }), true)
  assert.equal(isOut({ ...fine, commanderDamage: { a: 21 } }), true)
})
