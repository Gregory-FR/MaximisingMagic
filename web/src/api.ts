import type { Deck, Game, Stats, TableState, User } from '../../shared/types.ts'

/** Where the website lives. The Android app has it built in; the site is just itself. */
export const SERVER_URL: string = (import.meta.env.VITE_SERVER_URL || location.origin).replace(/\/+$/, '')

export interface Session { token: string; user: User }

const KEY = 'session'
export const loadSession = (): Session | null => JSON.parse(localStorage.getItem(KEY) ?? 'null')
export function storeSession(session: Session | null) {
  if (session) localStorage.setItem(KEY, JSON.stringify(session))
  else localStorage.removeItem(KEY)
}

/** `status` is 0 when the server could not be reached at all. */
export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

let onSignedOut = () => {}
export const setSignedOutHandler = (handler: () => void) => { onSignedOut = handler }

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = loadSession()?.token
  let res: Response, text: string
  try {
    res = await fetch(`${SERVER_URL}/api${path}`, {
      method,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      keepalive: method === 'PUT', // finish saving even if the app is closed
      signal: AbortSignal.timeout(20_000),
    })
    text = await res.text()
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection.")
  }
  let data
  try { data = text ? JSON.parse(text) : null } catch { throw new ApiError(res.status || 500, 'The server is not responding properly.') }
  if (!res.ok) {
    if (res.status === 401 && token) onSignedOut()
    throw new ApiError(res.status, data?.error ?? 'Something went wrong. Try again.')
  }
  return data
}

export const api = {
  signUp: (username: string, password: string) => request<Session>('POST', '/signup', { username, password }),
  logIn: (username: string, password: string) => request<Session>('POST', '/login', { username, password }),
  logOut: () => request<null>('POST', '/logout'),
  decks: () => request<Deck[]>('GET', '/decks'),
  addDeck: (deck: Omit<Deck, 'id'>) => request<Deck>('POST', '/decks', deck),
  removeDeck: (id: string) => request<null>('DELETE', `/decks/${id}`),
  stats: () => request<Stats>('GET', '/stats'),
  currentGame: () => request<Game | null>('GET', '/games/current'),
  host: (deckId: string, startingLife: number) => request<Game>('POST', '/games', { deckId, startingLife }),
  join: (code: string, deckId: string) => request<Game>('POST', '/games/join', { code, deckId }),
  leave: (id: string) => request<null>('POST', `/games/${id}/leave`),
  start: (id: string) => request<null>('POST', `/games/${id}/start`),
  saveTable: (id: string, table: TableState) => request<null>('PUT', `/games/${id}/table`, table),
  saveTurn: (id: string, turn: number) => request<null>('PUT', `/games/${id}/turn`, { turn }),
  finish: (id: string, winnerId: string | null, table: TableState) =>
    request<null>('POST', `/games/${id}/finish`, { winnerId, table }),
}
