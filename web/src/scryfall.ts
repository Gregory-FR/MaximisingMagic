import type { Commander } from '../../shared/types.ts'

interface Face { image_uris?: { art_crop: string }; artist?: string }
interface Card extends Face { name: string; card_faces?: Face[] }

/** Cards that can be a commander and match what has been typed so far. */
export async function searchCommanders(text: string, signal: AbortSignal): Promise<Commander[]> {
  // Keep only words, so typing a colon or quote is not read as search syntax.
  const words = text.replace(/[^\p{L}\p{N}' -]/gu, ' ').trim()
  if (words.length < 2) return []
  const query = new URLSearchParams({ q: `is:commander game:paper ${words}`, order: 'edhrec' })
  const res = await fetch(`https://api.scryfall.com/cards/search?${query}`, { signal })
  if (res.status === 404) return []
  if (!res.ok) throw new Error('Card search failed')
  const { data } = await res.json() as { data: Card[] }
  return data.slice(0, 12).map((card) => {
    // Double-faced cards keep their art on each face.
    const face = card.image_uris ? card : card.card_faces?.[0]
    return { name: card.name, image: face?.image_uris?.art_crop ?? null, artist: face?.artist ?? card.artist ?? null }
  })
}
