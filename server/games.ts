import { randomInt, randomUUID } from 'node:crypto'
import {
  CODE_ALPHABET, CODE_LENGTH, MAX_PLAYERS, MAX_TURN, MIN_PLAYERS, STARTING_LIFE,
  type Game, type GameStatus, type Stats, type TableState,
} from '../shared/types.ts'
import { db } from './db.ts'
import { requireDeck, toCommander } from './decks.ts'
import { HttpError } from './errors.ts'

const RESUME_MS = 24 * 60 * 60 * 1000

const newCode = () => Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')

export async function getGame(gameId: string): Promise<Game> {
  const [games, players] = await db.batch([
    { sql: 'SELECT * FROM games WHERE id = ?', args: [gameId] },
    {
      sql: `SELECT p.*, u.username, d.name, d.commander_name, d.commander_image, d.commander_artist
            FROM game_players p JOIN users u ON u.id = p.user_id JOIN decks d ON d.id = p.deck_id
            WHERE p.game_id = ? ORDER BY p.seat, p.rowid`,
      args: [gameId],
    },
  ], 'read')
  const [game] = games.rows
  if (!game) throw new HttpError(404, 'That game no longer exists.')
  return {
    id: String(game.id),
    code: String(game.code),
    hostId: String(game.host_id),
    status: game.status as GameStatus,
    startingLife: Number(game.starting_life),
    winnerId: game.winner_id as string | null,
    finalTurn: game.final_turn as number | null,
    players: players.rows.map((row) => ({
      userId: String(row.user_id),
      username: String(row.username),
      deckName: String(row.name),
      commander: toCommander(row),
      seat: Number(row.seat),
      life: Number(row.life),
      poison: Number(row.poison),
      commanderDamage: JSON.parse(String(row.commander_damage)),
    })),
  }
}

export async function getGameFor(userId: string, gameId: string) {
  const game = await getGame(gameId)
  if (!game.players.some((p) => p.userId === userId)) throw new HttpError(404, 'You are not in that game.')
  return game
}

async function requireHost(userId: string, gameId: string, status: GameStatus) {
  const game = await getGameFor(userId, gameId)
  if (game.hostId !== userId) throw new HttpError(403, 'Only the host can do that.')
  if (game.status !== status) throw new HttpError(409, 'The game has already moved on.')
  return game
}

/** The unfinished game this player should be offered to go back to. */
export async function currentGame(userId: string) {
  const { rows: [row] } = await db.execute({
    sql: `SELECT g.id FROM games g JOIN game_players p ON p.game_id = g.id
          WHERE p.user_id = ? AND g.status IN ('lobby', 'active') AND g.created_at > ?
          ORDER BY g.created_at DESC LIMIT 1`,
    args: [userId, Date.now() - RESUME_MS],
  })
  return row ? getGame(String(row.id)) : null
}

/** Returns the new game plus any unfinished games it replaced. */
export async function hostGame(userId: string, body: unknown) {
  const { deckId, startingLife } = (body ?? {}) as Record<string, unknown>
  const deck = await requireDeck(userId, deckId)
  const life = STARTING_LIFE.find((n) => n === startingLife)
  if (!life) throw new HttpError(400, 'Choose a starting life total.')
  const id = randomUUID()
  const [replaced] = await db.batch([
    {
      sql: `UPDATE games SET status = 'cancelled' WHERE host_id = ? AND status IN ('lobby', 'active') RETURNING id`,
      args: [userId],
    },
    {
      sql: `INSERT INTO games (id, code, host_id, status, starting_life, created_at) VALUES (?, ?, ?, 'lobby', ?, ?)`,
      args: [id, newCode(), userId, life, Date.now()],
    },
    {
      sql: 'INSERT INTO game_players (game_id, user_id, deck_id, seat, life) VALUES (?, ?, ?, 0, ?)',
      args: [id, userId, deck, life],
    },
  ], 'write')
  return { game: await getGame(id), replaced: replaced.rows.map((row) => String(row.id)) }
}

export async function joinGame(userId: string, body: unknown) {
  const { code, deckId } = (body ?? {}) as Record<string, unknown>
  const { rows: [row] } = await db.execute({
    sql: 'SELECT id, status FROM games WHERE code = ?', args: [String(code ?? '').trim().toUpperCase()],
  })
  if (!row) throw new HttpError(404, 'No game found with that code.')
  const id = String(row.id)
  const game = await getGame(id)
  const alreadyIn = game.players.some((p) => p.userId === userId)
  if (alreadyIn && game.status === 'active') return game
  if (game.status !== 'lobby') {
    throw new HttpError(409, game.status === 'active' ? 'That game has already started.' : 'That game is over.')
  }
  const deck = await requireDeck(userId, deckId)
  // One statement, so two people scanning at once cannot overfill the table.
  const { rowsAffected } = await db.execute({
    sql: `INSERT INTO game_players (game_id, user_id, deck_id, seat, life)
          SELECT g.id, ?, ?, (SELECT COALESCE(MAX(seat), -1) + 1 FROM game_players WHERE game_id = g.id), g.starting_life
          FROM games g WHERE g.id = ? AND g.status = 'lobby'
            AND (SELECT COUNT(*) FROM game_players WHERE game_id = g.id AND user_id <> ?) < ?
          ON CONFLICT (game_id, user_id) DO UPDATE SET deck_id = excluded.deck_id`,
    args: [userId, deck, id, userId, MAX_PLAYERS],
  })
  if (!rowsAffected) throw new HttpError(409, 'That table is full or has already started.')
  return getGame(id)
}

/** A guest leaves the lobby; the host leaving calls the whole game off. */
export async function leaveGame(userId: string, gameId: string) {
  const game = await getGameFor(userId, gameId)
  if (game.hostId === userId) {
    await db.execute({
      sql: `UPDATE games SET status = 'cancelled' WHERE id = ? AND status IN ('lobby', 'active')`, args: [gameId],
    })
  } else {
    const { rowsAffected } = await db.execute({
      sql: `DELETE FROM game_players WHERE game_id = ? AND user_id = ?
            AND EXISTS (SELECT 1 FROM games WHERE id = ? AND status = 'lobby')`,
      args: [gameId, userId, gameId],
    })
    if (!rowsAffected) throw new HttpError(409, 'The game has already started.')
  }
}

export async function startGame(userId: string, gameId: string) {
  const game = await requireHost(userId, gameId, 'lobby')
  if (game.players.length < MIN_PLAYERS) throw new HttpError(409, 'You need at least two players.')
  await db.execute({
    sql: `UPDATE games SET status = 'active', started_at = ? WHERE id = ? AND status = 'lobby'`,
    args: [Date.now(), gameId],
  })
}

const isCounter = (n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 9999

function tableUpdates(game: Game, input: unknown) {
  const ids = new Set(game.players.map((p) => p.userId))
  const isDamage = (damage: unknown, victim: string) =>
    !!damage && typeof damage === 'object' && Object.entries(damage).every(([from, n]) =>
      from !== victim && game.players.some((p) => p.userId === from) && isCounter(n))
  const valid = Array.isArray(input) && input.length === ids.size &&
    input.every((p) => p && ids.delete(p.userId) &&
      Number.isInteger(p.life) && Math.abs(p.life) <= 99999 &&
      isCounter(p.poison) && isDamage(p.commanderDamage, p.userId) &&
      Number.isInteger(p.seat) && p.seat >= 0 && p.seat < MAX_PLAYERS)
  if (!valid) throw new HttpError(400, 'Invalid table state.')
  return (input as TableState).map((p) => ({
    sql: `UPDATE game_players SET life = ?, poison = ?, commander_damage = ?, seat = ? WHERE game_id = ? AND user_id = ?
          AND EXISTS (SELECT 1 FROM games WHERE id = ? AND status = 'active')`,
    args: [p.life, p.poison, JSON.stringify(p.commanderDamage), p.seat, game.id, p.userId, game.id],
  }))
}

export async function saveTable(userId: string, gameId: string, body: unknown) {
  const game = await requireHost(userId, gameId, 'active')
  await db.batch(tableUpdates(game, body), 'write')
}

export async function finishGame(userId: string, gameId: string, body: unknown) {
  const { winnerId, table } = (body ?? {}) as Record<string, unknown>
  const game = await requireHost(userId, gameId, 'active')
  if (winnerId !== null && !game.players.some((p) => p.userId === winnerId)) {
    throw new HttpError(400, 'Choose who won.')
  }
  await db.batch([
    ...tableUpdates(game, table),
    {
      sql: `UPDATE games SET status = 'finished', winner_id = ?, finished_at = ? WHERE id = ? AND status = 'active'`,
      args: [winnerId as string | null, Date.now(), gameId],
    },
  ], 'write')
}

/** Optional extra after the game, from the winner or from the host's device at the table. */
export async function recordTurn(userId: string, gameId: string, body: unknown) {
  const { turn } = (body ?? {}) as Record<string, unknown>
  const game = await getGameFor(userId, gameId)
  if (userId !== game.winnerId && userId !== game.hostId) throw new HttpError(403, 'Only the winner or the host can do that.')
  if (game.status !== 'finished') throw new HttpError(409, 'The game is not finished.')
  if (!Number.isInteger(turn) || (turn as number) < 1 || (turn as number) > MAX_TURN) {
    throw new HttpError(400, `Enter a turn from 1 to ${MAX_TURN}.`)
  }
  await db.execute({ sql: 'UPDATE games SET final_turn = ? WHERE id = ?', args: [turn as number, gameId] })
}

export async function getStats(userId: string): Promise<Stats> {
  const [standings, decks, recent] = await db.batch([
    {
      sql: `SELECT u.id, u.username, COUNT(g.id) AS games, COUNT(CASE WHEN g.winner_id = u.id THEN 1 END) AS wins
            FROM users u
            LEFT JOIN game_players p ON p.user_id = u.id
            LEFT JOIN games g ON g.id = p.game_id AND g.status = 'finished'
            WHERE u.id = ? OR u.id IN (
              SELECT them.user_id FROM game_players me
              JOIN games shared ON shared.id = me.game_id AND shared.status = 'finished'
              JOIN game_players them ON them.game_id = me.game_id
              WHERE me.user_id = ?)
            GROUP BY u.id ORDER BY wins DESC, games ASC, u.username`,
      args: [userId, userId],
    },
    {
      sql: `SELECT d.*, COUNT(*) AS games, COUNT(CASE WHEN g.winner_id = p.user_id THEN 1 END) AS wins
            FROM game_players p JOIN games g ON g.id = p.game_id AND g.status = 'finished'
            JOIN decks d ON d.id = p.deck_id
            WHERE p.user_id = ? GROUP BY d.id ORDER BY wins DESC, games ASC`,
      args: [userId],
    },
    {
      sql: `SELECT g.id, g.finished_at, g.winner_id, g.final_turn, p.user_id, u.username,
                   d.commander_name, d.commander_image, d.commander_artist
            FROM (SELECT games.* FROM games JOIN game_players mine ON mine.game_id = games.id
                  WHERE mine.user_id = ? AND games.status = 'finished'
                  ORDER BY finished_at DESC LIMIT 20) g
            JOIN game_players p ON p.game_id = g.id
            JOIN users u ON u.id = p.user_id JOIN decks d ON d.id = p.deck_id
            ORDER BY g.finished_at DESC, g.id, p.seat`,
      args: [userId],
    },
  ], 'read')

  const games = new Map<string, Stats['recent'][number]>()
  for (const row of recent.rows) {
    const id = String(row.id)
    if (!games.has(id)) {
      games.set(id, {
        id, finishedAt: Number(row.finished_at), winnerId: row.winner_id as string | null,
        finalTurn: row.final_turn as number | null, players: [],
      })
    }
    games.get(id)!.players.push({
      userId: String(row.user_id), username: String(row.username), commander: toCommander(row),
    })
  }
  return {
    standings: standings.rows.map((row) => ({
      userId: String(row.id), username: String(row.username), games: Number(row.games), wins: Number(row.wins),
    })),
    decks: decks.rows.map((row) => ({
      deckId: String(row.id), name: String(row.name), commander: toCommander(row),
      games: Number(row.games), wins: Number(row.wins),
    })),
    recent: [...games.values()],
  }
}
