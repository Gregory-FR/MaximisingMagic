import { randomUUID } from 'node:crypto'
import type { Commander, Deck } from '../shared/types.ts'
import { db, type Row } from './db.ts'
import { HttpError } from './errors.ts'

export const toCommander = (row: Row): Commander => ({
  name: String(row.commander_name),
  image: row.commander_image as string | null,
  artist: row.commander_artist as string | null,
})

const toDeck = (row: Row): Deck => ({ id: String(row.id), name: String(row.name), commander: toCommander(row) })

export const isId = (value: unknown): value is string =>
  typeof value === 'string' && /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value)

function text(value: unknown, max: number) {
  return typeof value === 'string' && !value.includes('\0') && value.trim() && value.trim().length <= max ? value.trim() : null
}

export async function listDecks(userId: string) {
  const rows = await db.query('SELECT * FROM decks WHERE user_id = $1 AND NOT archived ORDER BY created_at DESC', [userId])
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
  await db.query(
    `INSERT INTO decks (id, user_id, name, commander_name, commander_image, commander_artist)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [deck.id, userId, name, commanderName, image, deck.commander.artist])
  return deck
}

/** Hides the deck but keeps the games it played. */
export async function archiveDeck(userId: string, deckId: string) {
  if (!isId(deckId)) return
  await db.query('UPDATE decks SET archived = true WHERE id = $1 AND user_id = $2', [deckId, userId])
}

export async function requireDeck(userId: string, deckId: unknown) {
  const [row] = isId(deckId)
    ? await db.query('SELECT id FROM decks WHERE id = $1 AND user_id = $2 AND NOT archived', [deckId, userId])
    : []
  if (!row) throw new HttpError(400, 'Choose a deck first.')
  return String(row.id)
}
