import { randomInt, randomUUID } from 'node:crypto'
import {
  CODE_ALPHABET, CODE_LENGTH, HISTORY_PAGE, MAX_PLAYERS, MAX_TURN, MIN_PLAYERS, STARTING_LIFE,
  type Game, type GameResult, type GameStatus, type PastGame, type Player, type Stats,
} from '../shared/types.ts'
import { db, type Query, type Row } from './db.ts'
import { isId, requireDeck, toCommander } from './decks.ts'
import { HttpError } from './errors.ts'

const RESUME_MS = 24 * 60 * 60 * 1000

const newCode = () => Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')

const toPlayer = (row: Row): Player => ({
  userId: String(row.user_id),
  username: String(row.username),
  deckName: String(row.name),
  commander: toCommander(row),
})

export async function getGame(gameId: string): Promise<Game> {
  const rows = isId(gameId) ? await db.query(
    `SELECT g.*, p.user_id, u.username, d.name, d.commander_name, d.commander_image, d.commander_artist
     FROM games g JOIN game_players p ON p.game_id = g.id
     JOIN users u ON u.id = p.user_id JOIN decks d ON d.id = p.deck_id
     WHERE g.id = $1 ORDER BY p.seat`, [gameId]) : []
  const [game] = rows
  if (!game) throw new HttpError(404, 'That game no longer exists.')
  return {
    id: String(game.id),
    code: String(game.code),
    hostId: String(game.host_id),
    status: game.status as GameStatus,
    startingLife: Number(game.starting_life),
    winnerId: game.winner_id as string | null,
    finalTurn: game.final_turn as number | null,
    players: rows.map(toPlayer),
  }
}

/** Makes joining, leaving, starting and finishing the same game take turns. */
async function lockGame(query: Query, gameId: string) {
  const [row] = await query('SELECT status, winner_id, started_at FROM games WHERE id = $1 FOR UPDATE', [gameId])
  return { status: row.status as GameStatus, winnerId: row.winner_id as string | null, startedAt: row.started_at as Date | null }
}

export async function getGameFor(userId: string, gameId: string) {
  const game = await getGame(gameId)
  if (!game.players.some((p) => p.userId === userId)) throw new HttpError(404, 'You are not in that game.')
  return game
}

async function getHostedGame(userId: string, gameId: string) {
  const game = await getGameFor(userId, gameId)
  if (game.hostId !== userId) throw new HttpError(403, 'Only the host can do that.')
  return game
}

/** The unfinished game this player should be offered to go back to. */
export async function currentGame(userId: string) {
  const [row] = await db.query(
    `SELECT g.id FROM games g JOIN game_players p ON p.game_id = g.id
     WHERE p.user_id = $1 AND g.status IN ('lobby', 'active') AND g.created_at > $2
     ORDER BY g.created_at DESC LIMIT 1`, [userId, new Date(Date.now() - RESUME_MS)])
  return row ? getGame(String(row.id)) : null
}

/** Returns the new game plus any unfinished games it replaced. */
export async function hostGame(userId: string, body: unknown) {
  const { deckId, startingLife } = (body ?? {}) as Record<string, unknown>
  const deck = await requireDeck(userId, deckId)
  const life = STARTING_LIFE.find((n) => n === startingLife)
  if (!life) throw new HttpError(400, 'Choose a starting life total.')
  const id = randomUUID()
  const replaced = await db.transaction(async (query) => {
    // Two quick taps on "Host game" must take turns, as a host has one open game.
    await query('SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE', [userId])
    const rows = await query(
      `UPDATE games SET status = 'cancelled' WHERE host_id = $1 AND status IN ('lobby', 'active') RETURNING id`, [userId])
    await query('INSERT INTO games (id, code, host_id, starting_life) VALUES ($1, $2, $3, $4)', [id, newCode(), userId, life])
    await query('INSERT INTO game_players (game_id, user_id, deck_id, seat) VALUES ($1, $2, $3, 0)', [id, userId, deck])
    return rows
  })
  return { game: await getGame(id), replaced: replaced.map((row) => String(row.id)) }
}

export async function joinGame(userId: string, body: unknown) {
  const { code, deckId } = (body ?? {}) as Record<string, unknown>
  const typed = String(code ?? '').trim().toUpperCase()
  const [row] = typed.length === CODE_LENGTH && !typed.includes('\0')
    ? await db.query('SELECT id FROM games WHERE code = $1', [typed])
    : []
  if (!row) throw new HttpError(404, 'No game found with that code.')
  const id = String(row.id)
  const game = await getGame(id)
  if (game.status === 'active' && game.players.some((p) => p.userId === userId)) return game
  if (game.status !== 'lobby') {
    throw new HttpError(409, game.status === 'active' ? 'That game has already started.' : 'That game is over.')
  }
  const deck = await requireDeck(userId, deckId)
  await db.transaction(async (query) => {
    const { status } = await lockGame(query, id)
    const seated = await query('SELECT user_id, seat FROM game_players WHERE game_id = $1', [id])
    const others = seated.filter((p) => p.user_id !== userId)
    if (status !== 'lobby' || others.length >= MAX_PLAYERS) {
      throw new HttpError(409, 'That table is full or has already started.')
    }
    const seat = Math.max(-1, ...seated.map((p) => Number(p.seat))) + 1
    await query(
      `INSERT INTO game_players (game_id, user_id, deck_id, seat) VALUES ($1, $2, $3, $4)
       ON CONFLICT (game_id, user_id) DO UPDATE SET deck_id = excluded.deck_id`, [id, userId, deck, seat])
  })
  return getGame(id)
}

/** A guest leaves the lobby; the host leaving calls the whole game off. */
export async function leaveGame(userId: string, gameId: string) {
  const game = await getGameFor(userId, gameId)
  if (game.hostId === userId) {
    await db.query(`UPDATE games SET status = 'cancelled' WHERE id = $1 AND status IN ('lobby', 'active')`, [gameId])
    return
  }
  await db.transaction(async (query) => {
    const { status } = await lockGame(query, gameId)
    if (status !== 'lobby') throw new HttpError(409, 'The game has already started.')
    await query('DELETE FROM game_players WHERE game_id = $1 AND user_id = $2', [gameId, userId])
  })
}

/** Safe to repeat, in case the hub never received the first reply. */
export async function startGame(userId: string, gameId: string) {
  await getHostedGame(userId, gameId)
  await db.transaction(async (query) => {
    const { status } = await lockGame(query, gameId)
    if (status === 'active') return
    if (status !== 'lobby') throw new HttpError(409, 'The game has already moved on.')
    const players = await query('SELECT 1 FROM game_players WHERE game_id = $1', [gameId])
    if (players.length < MIN_PLAYERS) throw new HttpError(409, 'You need at least two players.')
    await query(`UPDATE games SET status = 'active', started_at = $1 WHERE id = $2`, [new Date(), gameId])
  })
  return getGame(gameId)
}

const isTurn = (turn: unknown): turn is number =>
  Number.isInteger(turn) && (turn as number) >= 1 && (turn as number) <= MAX_TURN

/**
 * Safe to repeat: the hub resends until it hears back. A cancelled game is
 * accepted because hosting again cancels one whose result is still on its way.
 */
export async function recordResult(userId: string, gameId: string, body: unknown) {
  const { winnerId, finalTurn, finishedAt } = (body ?? {}) as Partial<GameResult>
  const game = await getHostedGame(userId, gameId)
  if (winnerId === undefined || (winnerId !== null && !game.players.some((p) => p.userId === winnerId))) {
    throw new HttpError(400, 'Choose who won.')
  }
  if (finalTurn !== null && !isTurn(finalTurn)) throw new HttpError(400, `Enter a turn from 1 to ${MAX_TURN}.`)
  if (!Number.isInteger(finishedAt)) throw new HttpError(400, 'Invalid finish time.')
  await db.transaction(async (query) => {
    const { status, winnerId: recorded, startedAt } = await lockGame(query, gameId)
    if (!startedAt) throw new HttpError(409, 'That game was never started.')
    if (status !== 'finished') {
      const finished = new Date(Math.max(startedAt.getTime(), Math.min(finishedAt!, Date.now())))
      await query(
        `UPDATE games SET status = 'finished', winner_id = $1, final_turn = $2, finished_at = $3 WHERE id = $4`,
        [winnerId, finalTurn, finished, gameId])
    } else if (recorded !== winnerId) {
      throw new HttpError(409, 'This game already has a different result.')
    } else if (finalTurn !== null) {
      await query('UPDATE games SET final_turn = $1 WHERE id = $2', [finalTurn, gameId])
    }
  })
}

/** Optional extra after the game, from the winner or from the host's device at the table. */
export async function recordTurn(userId: string, gameId: string, body: unknown) {
  const { turn } = (body ?? {}) as Record<string, unknown>
  const game = await getGameFor(userId, gameId)
  if (userId !== game.winnerId && userId !== game.hostId) throw new HttpError(403, 'Only the winner or the host can do that.')
  if (game.status !== 'finished') throw new HttpError(409, 'The game is not finished.')
  if (!isTurn(turn)) throw new HttpError(400, `Enter a turn from 1 to ${MAX_TURN}.`)
  await db.query('UPDATE games SET final_turn = $1 WHERE id = $2', [turn, gameId])
}

export async function getHistory(userId: string, before: Date | null): Promise<PastGame[]> {
  const rows = await db.query(
    `SELECT g.id AS game_id, g.finished_at, g.winner_id, g.final_turn, p.user_id, u.username,
            d.name, d.commander_name, d.commander_image, d.commander_artist
     FROM (SELECT games.* FROM games JOIN game_players mine ON mine.game_id = games.id
           WHERE mine.user_id = $1 AND games.status = 'finished'
             AND ($2::timestamptz IS NULL OR games.finished_at < $2)
           ORDER BY finished_at DESC LIMIT $3) g
     JOIN game_players p ON p.game_id = g.id
     JOIN users u ON u.id = p.user_id JOIN decks d ON d.id = p.deck_id
     ORDER BY g.finished_at DESC, g.id, p.seat`, [userId, before, HISTORY_PAGE])
  const games = new Map<string, PastGame>()
  for (const row of rows) {
    const id = String(row.game_id)
    if (!games.has(id)) {
      games.set(id, {
        id, finishedAt: (row.finished_at as Date).getTime(), winnerId: row.winner_id as string | null,
        finalTurn: row.final_turn as number | null, players: [],
      })
    }
    games.get(id)!.players.push(toPlayer(row))
  }
  return [...games.values()]
}

export async function getStats(userId: string): Promise<Stats> {
  const [standings, decks] = await Promise.all([
    db.query(
      `WITH people AS (
         SELECT $1::uuid AS id
         UNION
         SELECT them.user_id FROM game_players me
         JOIN games g ON g.id = me.game_id AND g.status = 'finished'
         JOIN game_players them ON them.game_id = me.game_id
         WHERE me.user_id = $1
       )
       SELECT u.id, u.username, record.games, record.wins
       FROM people JOIN users u ON u.id = people.id
       CROSS JOIN LATERAL (
         SELECT COUNT(*) AS games, COUNT(*) FILTER (WHERE g.winner_id = p.user_id) AS wins
         FROM game_players p JOIN games g ON g.id = p.game_id AND g.status = 'finished'
         WHERE p.user_id = u.id
       ) record
       ORDER BY record.wins DESC, record.games, u.username`, [userId]),
    db.query(
      `SELECT d.*, COUNT(*) AS games, COUNT(*) FILTER (WHERE g.winner_id = p.user_id) AS wins
       FROM game_players p JOIN games g ON g.id = p.game_id AND g.status = 'finished'
       JOIN decks d ON d.id = p.deck_id
       WHERE p.user_id = $1 GROUP BY d.id ORDER BY wins DESC, games`, [userId]),
  ])

  return {
    standings: standings.map((row) => ({
      userId: String(row.id), username: String(row.username), games: Number(row.games), wins: Number(row.wins),
    })),
    decks: decks.map((row) => ({
      deckId: String(row.id), name: String(row.name), commander: toCommander(row),
      games: Number(row.games), wins: Number(row.wins),
    })),
  }
}
