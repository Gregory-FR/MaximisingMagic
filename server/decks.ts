import { randomUUID } from 'node:crypto'
import type { Row } from '@libsql/client'
import type { Commander, Deck } from '../shared/types.ts'
import { db } from './db.ts'
import { HttpError } from './errors.ts'

export const toCommander = (row: Row): Commander => ({
  name: String(row.commander_name),
  image: row.commander_image as string | null,
  artist: row.commander_artist as string | null,
})

const toDeck = (row: Row): Deck => ({ id: String(row.id), name: String(row.name), commander: toCommander(row) })

function text(value: unknown, max: number) {
  return typeof value === 'string' && value.trim() && value.trim().length <= max ? value.trim() : null
}

export async function listDecks(userId: string) {
  const { rows } = await db.execute({
    sql: 'SELECT * FROM decks WHERE user_id = ? AND archived = 0 ORDER BY created_at DESC', args: [userId],
  })
  return rows.map(toDeck)
}

export async function addDeck(userId: string, body: unknown): Promise<Deck> {
  const input = (body ?? {}) as { name?: unknown; commander?: Record<string, unknown> }
  const commanderName = text(input.commander?.name, 150)
  if (!commanderName) throw new HttpError(400, 'Choose a commander.')
  const name = text(input.name, 60) ?? commanderName.slice(0, 60)
  // Everyone at the table loads this image, so only accept Scryfall's.
  const image = text(input.commander?.image, 300)
  if (image && !image.startsWith('https://cards.scryfall.io/')) throw new HttpError(400, 'Unsupported image.')
  const deck: Deck = {
    id: randomUUID(), name,
    commander: { name: commanderName, image, artist: text(input.commander?.artist, 100) },
  }
  await db.execute({
    sql: `INSERT INTO decks (id, user_id, name, commander_name, commander_image, commander_artist, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [deck.id, userId, name, commanderName, image, deck.commander.artist, Date.now()],
  })
  return deck
}

/** Hides the deck but keeps the games it played. */
export async function archiveDeck(userId: string, deckId: string) {
  await db.execute({ sql: 'UPDATE decks SET archived = 1 WHERE id = ? AND user_id = ?', args: [deckId, userId] })
}

export async function requireDeck(userId: string, deckId: unknown) {
  const { rows: [row] } = typeof deckId === 'string'
    ? await db.execute({ sql: 'SELECT id FROM decks WHERE id = ? AND user_id = ? AND archived = 0', args: [deckId, userId] })
    : { rows: [] }
  if (!row) throw new HttpError(400, 'Choose a deck first.')
  return String(row.id)
}
