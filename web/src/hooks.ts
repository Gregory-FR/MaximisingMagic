import { useCallback, useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { KeepAwake } from '@capacitor-community/keep-awake'
import type { Game } from '../../shared/types.ts'
import { loadSession, SERVER_URL } from './api.ts'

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
