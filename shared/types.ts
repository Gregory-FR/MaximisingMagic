export interface User { id: string; username: string }

export interface Commander {
  name: string
  /** Scryfall art crop, or null when the commander was typed in by hand. */
  image: string | null
  artist: string | null
}

export interface Deck { id: string; name: string; commander: Commander }

export type GameStatus = 'lobby' | 'active' | 'finished' | 'cancelled'

export interface Player {
  userId: string
  username: string
  deckName: string
  commander: Commander
}

export interface Game {
  id: string
  code: string
  hostId: string
  status: GameStatus
  startingLife: number
  /** Set once finished. Null on a finished game means a draw. */
  winnerId: string | null
  /** The turn the game ended on, if anyone chose to record it. */
  finalTurn: number | null
  players: Player[]
}

/** One player's state during play. It stays on the hub and is never sent. */
export interface Seat {
  userId: string
  seat: number
  life: number
  poison: number
  /** Damage taken from each opponent's commander, by their user id. */
  commanderDamage: Record<string, number>
}

export interface GameResult {
  /** Null means a draw. */
  winnerId: string | null
  finalTurn: number | null
  finishedAt: number
}

export interface Standing { userId: string; username: string; games: number; wins: number }
export interface DeckRecord { deckId: string; name: string; commander: Commander; games: number; wins: number }
export interface PastGame {
  id: string
  finishedAt: number
  winnerId: string | null
  finalTurn: number | null
  players: Player[]
}
export interface Stats {
  /** You and everyone you have finished a game with, most wins first. */
  standings: Standing[]
  decks: DeckRecord[]
}

export const HISTORY_PAGE = 20
export const MIN_PLAYERS = 2
export const MAX_PLAYERS = 4
export const LETHAL_COMMANDER_DAMAGE = 21
export const MAX_TURN = 999
export const LETHAL_POISON = 10
export const STARTING_LIFE = [20, 25, 30, 40] as const
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const CODE_LENGTH = 6

export const isOut = (p: Pick<Seat, 'life' | 'poison' | 'commanderDamage'>) =>
  p.life <= 0 || p.poison >= LETHAL_POISON ||
  Object.values(p.commanderDamage).some((damage) => damage >= LETHAL_COMMANDER_DAMAGE)
