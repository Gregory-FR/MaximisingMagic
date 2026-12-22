import { useCallback, useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { KeepAwake } from '@capacitor-community/keep-awake'
import type { Game, TableState } from '../../shared/types.ts'
import { api, ApiError, loadSession, SERVER_URL } from './api.ts'

/** Follows a game over a WebSocket, reconnecting for as long as it is on screen. */
export function useLiveGame(initial: Game) {
  const [game, setGame] = useState(initial)
  useEffect(() => {
    let socket: WebSocket, retry: ReturnType<typeof setTimeout>, stopped = false
    const connect = () => {
      clearTimeout(retry)
      socket = new WebSocket(`${SERVER_URL.replace(/^http/, 'ws')}/live`)
      socket.onopen = () => socket.send(JSON.stringify({ token: loadSession()?.token, gameId: initial.id }))
      socket.onmessage = (event) => setGame(JSON.parse(event.data))
      socket.onclose = () => { if (!stopped) retry = setTimeout(connect, 1500) }
    }
    // Phones freeze background pages and may leave a dead socket behind.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      socket.onclose = null
      socket.close()
      connect()
    }
    connect()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stopped = true
      clearTimeout(retry)
      document.removeEventListener('visibilitychange', onVisible)
      socket.close()
    }
  }, [initial.id])
  return game
}

/**
 * The hub's copy of the table. Taps apply instantly here; the latest totals
 * are then sent to the server, retrying until they arrive.
 */
export function useTable(game: Game) {
  const [table, setTable] = useState<TableState>(() =>
    game.players.map(({ userId, life, poison, commanderDamage }, seat) => ({ userId, life, poison, commanderDamage, seat })))
  const [offline, setOffline] = useState(false)
  const latest = useRef(table)
  const dirty = useRef(false)
  const sending = useRef(false)

  const flush = useCallback(async () => {
    if (sending.current) return
    sending.current = true
    while (dirty.current) {
      dirty.current = false // taps made during this request go together in the next one
      try {
        await api.saveTable(game.id, latest.current)
        setOffline(false)
      } catch (error) {
        const status = error instanceof ApiError ? error.status : 0
        if (status >= 400 && status < 500) break // the game is over; retrying cannot help
        dirty.current = true
        setOffline(true)
        await new Promise((done) => setTimeout(done, 1500))
      }
    }
    sending.current = false
  }, [game.id])

  const change = useCallback((update: (table: TableState) => TableState) => {
    latest.current = update(latest.current)
    setTable(latest.current)
    dirty.current = true
    void flush()
  }, [flush])

  return { table, change, offline }
}

/** Stops the screen from sleeping while a game is showing. */
export function useKeepAwake() {
  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      void KeepAwake.keepAwake()
      return () => { void KeepAwake.allowSleep() }
    }
    let lock: WakeLockSentinel | undefined, stopped = false
    const acquire = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        lock = await navigator.wakeLock?.request('screen')
        if (stopped) void lock?.release()
      } catch { /* refused, e.g. in low-power mode: the screen just sleeps as usual */ }
    }
    void acquire()
    document.addEventListener('visibilitychange', acquire) // the lock is dropped when hidden
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', acquire)
      void lock?.release()
    }
  }, [])
}

/** Runs an async action, exposing whether it is busy and what went wrong. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = useCallback(async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try { await action() } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.') }
    setBusy(false)
  }, [])
  return { busy, error, run }
}
