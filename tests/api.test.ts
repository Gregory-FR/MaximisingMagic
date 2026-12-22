import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { after, before, test } from 'node:test'
import WebSocket from 'ws'
import { isOut, type Deck, type Game, type Stats, type User } from '../shared/types.ts'

process.env.DATABASE_URL = `file:${mkdtempSync(`${tmpdir()}/magic-`)}/test.db`
const { buildServer } = await import('../server/app.ts')
const server = buildServer()
let base = ''

before(async () => {
  await new Promise<void>((done) => server.listen(0, done))
  base = `localhost:${(server.address() as AddressInfo).port}`
})
after(() => { server.closeAllConnections(); server.close(); setTimeout(() => process.exit(), 200).unref() })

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

const lives = (players: { id: string }[], ...life: number[]) =>
  players.map((p, seat) => ({ userId: p.id, life: life[seat], seat, poison: 0, commanderDamage: {} }))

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

test('decks: only Scryfall images, and only your own decks', async () => {
  const a = await player('deckA'), b = await player('deckB')
  const bad = await call(a.token, 'POST', '/decks', { commander: { name: 'X', image: 'https://evil.example/x.png' } })
  assert.equal(bad.status, 400)
  assert.equal((await call(a.token, 'POST', '/games', { deckId: b.deckId, startingLife: 40 })).status, 400)
})

test('a full game: join, live life totals, winner, standings', async () => {
  const { players, host, guests, game } = await table('full', 4)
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

  assert.equal((await call(guests[0].token, 'POST', `/games/${game.id}/start`)).status, 403)
  assert.equal((await call(host.token, 'POST', `/games/${game.id}/start`)).status, 204)
  await until((g) => g.status === 'active')

  const state = lives(players, 40, 33, 40, -2)
  assert.equal((await call(guests[0].token, 'PUT', `/games/${game.id}/table`, state)).status, 403)
  assert.equal((await call(host.token, 'PUT', `/games/${game.id}/table`, state.slice(1))).status, 400)
  assert.equal((await call(host.token, 'PUT', `/games/${game.id}/table`, state)).status, 204)
  await until((g) => g.players[1].life === 33 && g.players[3].life === -2)

  const [attacker, victim] = [host.id, guests[0].id]
  const hit = (counters: object) => state.map((s) => s.userId === victim ? { ...s, ...counters } : s)
  const save = async (table: unknown) => (await call(host.token, 'PUT', `/games/${game.id}/table`, table)).status
  assert.equal(await save(hit({ commanderDamage: { [victim]: 3 } })), 400)
  assert.equal(await save(hit({ commanderDamage: { stranger: 3 } })), 400)
  assert.equal(await save(hit({ poison: -1 })), 400)
  assert.equal(await save(hit({ poison: 4, commanderDamage: { [attacker]: 7 } })), 204)
  await until((g) => g.players[1].poison === 4 && g.players[1].commanderDamage[attacker] === 7)

  const late = await player('late')
  assert.equal((await call(late.token, 'POST', '/games/join', { code: game.code, deckId: late.deckId })).status, 409)
  assert.equal((await call(guests[0].token, 'GET', '/games/current')).body.id, game.id)

  const turn = async (who: { token: string }, value: unknown) =>
    (await call(who.token, 'PUT', `/games/${game.id}/turn`, { turn: value })).status
  assert.equal(await turn(host, 9), 409)
  const finish = { winnerId: guests[0].id, table: state }
  assert.equal((await call(host.token, 'POST', `/games/${game.id}/finish`, { ...finish, winnerId: late.id })).status, 400)
  assert.equal((await call(host.token, 'POST', `/games/${game.id}/finish`, finish)).status, 204)
  assert.equal((await call(host.token, 'POST', `/games/${game.id}/finish`, finish)).status, 409)
  await until((g) => g.status === 'finished' && g.winnerId === guests[0].id && g.finalTurn === null)
  assert.equal(await turn(guests[1], 9), 403)
  assert.equal(await turn(guests[0], 0), 400)
  assert.equal(await turn(guests[0], 9), 204)
  await until((g) => g.finalTurn === 9)
  socket.close()

  const stats: Stats = (await call(host.token, 'GET', '/stats')).body
  assert.equal(stats.standings.length, 4)
  assert.deepEqual([stats.standings[0].username, stats.standings[0].wins, stats.standings[0].games], ['full1', 1, 1])
  assert.deepEqual([stats.decks[0].games, stats.decks[0].wins], [1, 0])
  assert.equal(stats.recent[0].players.length, 4)
  assert.equal(stats.recent[0].finalTurn, 9)
  const stranger: Stats = (await call(late.token, 'GET', '/stats')).body
  assert.deepEqual(stranger.standings.map((s) => [s.username, s.games]), [['late', 0]])
})

test('draws and abandoned games give nobody a win', async () => {
  const { players, host, game } = await table('draw', 2)
  await call(host.token, 'POST', `/games/${game.id}/start`)
  await call(host.token, 'POST', `/games/${game.id}/finish`, { winnerId: null, table: lives(players, 0, 0) })
  const next: Game = (await call(host.token, 'POST', '/games', { deckId: host.deckId, startingLife: 40 })).body
  await call(host.token, 'POST', `/games/${next.id}/leave`)
  const { standings }: Stats = (await call(host.token, 'GET', '/stats')).body
  assert.deepEqual(standings.map((s) => [s.games, s.wins]), [[1, 0], [1, 0]])
  assert.equal((await call(host.token, 'GET', '/games/current')).body, null)
})

test('a table cannot be overfilled by simultaneous scans', async () => {
  const { game } = await table('crowd', 3)
  const extra = await Promise.all(['x1', 'x2', 'x3'].map(player))
  const results = await Promise.all(extra.map((p) =>
    call(p.token, 'POST', '/games/join', { code: game.code, deckId: p.deckId })))
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409])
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
