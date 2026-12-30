import type { GameResult } from '../../shared/types.ts'
import { api, ApiError, loadSession } from './api.ts'

/** Something the hub still has to tell the server. A null result means the game was abandoned. */
export interface Outgoing { gameId: string; result: GameResult | null; error?: string }

const EMPTY: Outgoing[] = []
const listeners = new Set<() => void>()
let cache = { raw: '', items: EMPTY }
let sending = false
let failures = 0
let timer: ReturnType<typeof setTimeout> | undefined

const key = () => `outbox:${loadSession()?.user.id}`

export function outbox(): Outgoing[] {
  const raw = localStorage.getItem(key()) ?? ''
  if (raw !== cache.raw) cache = { raw, items: raw ? JSON.parse(raw) : EMPTY }
  return cache.items
}

function store(items: Outgoing[]) {
  localStorage.setItem(key(), JSON.stringify(items))
  listeners.forEach((notify) => notify())
}

export function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function enqueue(item: Outgoing) {
  store([...outbox().filter((o) => o.gameId !== item.gameId), item])
  void flush()
}

export const dismiss = (gameId: string) => store(outbox().filter((o) => o.gameId !== gameId))

export async function flush() {
  if (sending) return
  clearTimeout(timer)
  sending = true
  try {
    for (let next; loadSession() && (next = outbox().find((o) => !o.error));) {
      const { gameId, result } = next
      const sent = JSON.stringify(result)
      const userId = loadSession()!.user.id
      let error: string | undefined
      try {
        await (result ? api.sendResult(gameId, result) : api.leave(gameId))
      } catch (e) {
        const status = e instanceof ApiError ? e.status : 0
        if (status === 401) return
        if (status < 400 || status >= 500 || status === 408 || status === 429) throw e
        if (result) error = (e as Error).message
      }
      failures = 0
      if (loadSession()?.user.id !== userId) return
      // The final turn may have been added while this was being sent.
      store(outbox().flatMap((o) =>
        o.gameId !== gameId || JSON.stringify(o.result) !== sent ? [o] : error ? [{ ...o, error }] : []))
    }
  } catch {
    // Spread out, so a room full of hubs does not retry in step.
    const wait = Math.min(60_000, 2000 * 2 ** failures++) * (0.5 + Math.random() / 2)
    timer = setTimeout(() => void flush(), wait)
  } finally {
    sending = false
  }
}

const retryNow = () => { if (document.visibilityState === 'visible') void flush() }
addEventListener('online', retryNow)
document.addEventListener('visibilitychange', retryNow)
