import type { Game, Seat } from '../../shared/types.ts'

export interface HubGame { game: Game; table: Seat[] }

const key = (userId: string) => `hub:${userId}`

export const loadHub = (userId: string): HubGame | null => JSON.parse(localStorage.getItem(key(userId)) ?? 'null')
export const saveHub = (userId: string, hub: HubGame) => localStorage.setItem(key(userId), JSON.stringify(hub))
export const clearHub = (userId: string) => localStorage.removeItem(key(userId))

export const newHub = (game: Game): HubGame => ({
  game,
  table: game.players.map((p, seat) => ({
    userId: p.userId, seat, life: game.startingLife, poison: 0, commanderDamage: {},
  })),
})
