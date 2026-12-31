import { useCallback, useEffect, useState } from 'react'
import type { Game } from '../../shared/types.ts'
import { api, loadSession, setSignedOutHandler, storeSession, type Session } from './api.ts'
import { codeFrom } from './code.ts'
import { clearHub, loadHub, newHub, saveHub, type HubGame } from './hub.ts'
import { flush, outbox } from './outbox.ts'
import { Auth } from './screens/Auth.tsx'
import { GameScreen } from './screens/GameScreen.tsx'
import { Home } from './screens/Home.tsx'
import { HubScreen } from './screens/HubScreen.tsx'
import { StatsScreen } from './screens/Stats.tsx'

type View = 'home' | 'hub' | 'game' | 'stats'

export function App() {
  const [session, setSession] = useState(loadSession)
  // Set when the page was opened by scanning a QR code with the phone's camera.
  const [invite, setInvite] = useState(() => codeFrom(location.pathname))
  const [hub, setHub] = useState<HubGame | null>(() => session && loadHub(session.user.id))
  const [current, setCurrent] = useState<Game | null>(null)
  const [view, setView] = useState<View>(hub && !invite ? 'hub' : 'home')

  const signIn = (next: Session | null) => {
    storeSession(next)
    const saved = next && loadHub(next.user.id)
    setSession(next)
    setHub(saved)
    setCurrent(null)
    setView(saved && !invite ? 'hub' : 'home')
  }
  useEffect(() => setSignedOutHandler(() => signIn(null)), [])

  const userId = session?.user.id
  const refresh = useCallback(async () => {
    const game = await api.currentGame().catch(() => null)
    const mine = game && !outbox().some((o) => o.gameId === game.id) && loadHub(userId!)?.game.id !== game.id
    setCurrent(mine ? game : null)
    return mine ? game : null
  }, [userId])

  useEffect(() => {
    if (!userId) return
    void flush()
    let stale = false
    void refresh().then((game) => {
      if (!stale && game && !loadHub(userId) && !codeFrom(location.pathname)) setView('game')
    })
    return () => { stale = true }
  }, [userId, refresh])

  const enter = useCallback((game: Game) => {
    history.replaceState(null, '', '/')
    setInvite(null)
    setCurrent(game)
    setView('game')
  }, [])

  const dropHub = useCallback(() => {
    clearHub(userId!)
    setHub(null)
  }, [userId])

  if (!session) return <Auth invited={!!invite} onSignIn={signIn} />
  if (view === 'stats') return <StatsScreen me={session.user} onBack={() => setView('home')} />
  if (view === 'hub' && hub) {
    return (
      <HubScreen
        key={hub.game.id} initial={hub} me={session.user} onOver={() => clearHub(session.user.id)}
        onHome={() => { setHub(loadHub(session.user.id)); setView('home') }}
        onStats={() => { setHub(null); setView('stats') }}
      />
    )
  }
  if (view === 'game' && current) {
    return (
      <GameScreen
        key={current.id} initial={current} me={session.user}
        onHome={() => { setView('home'); void refresh() }}
        onStats={() => { setCurrent(null); setView('stats') }}
        onHub={(game) => {
          const next = newHub(game)
          saveHub(session.user.id, next)
          void navigator.storage?.persist?.()
          setHub(next)
          setCurrent(null)
          setView('hub')
        }}
      />
    )
  }
  return (
    <Home
      me={session.user} current={current} hub={hub} invite={invite} onEnter={enter}
      onHosted={(game) => { dropHub(); enter(game) }}
      onReturnToHub={() => setView('hub')}
      onDismissInvite={() => { history.replaceState(null, '', '/'); setInvite(null) }}
      onStats={() => setView('stats')}
      onLogOut={() => { api.logOut().catch(() => {}); signIn(null) }}
    />
  )
}
