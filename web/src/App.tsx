import { useCallback, useEffect, useState } from 'react'
import type { Game } from '../../shared/types.ts'
import { api, loadSession, setSignedOutHandler, storeSession, type Session } from './api.ts'
import { codeFrom } from './code.ts'
import { Auth } from './screens/Auth.tsx'
import { GameScreen } from './screens/GameScreen.tsx'
import { Home } from './screens/Home.tsx'
import { StatsScreen } from './screens/Stats.tsx'

export function App() {
  const [session, setSession] = useState(loadSession)
  // Set when the page was opened by scanning a QR code with the phone's camera.
  const [invite, setInvite] = useState(() => codeFrom(location.pathname))
  const [current, setCurrent] = useState<Game | null>(null)
  const [view, setView] = useState<'home' | 'game' | 'stats'>('home')

  const signIn = (next: Session | null) => {
    storeSession(next)
    setSession(next)
    setCurrent(null)
    setView('home')
  }
  useEffect(() => setSignedOutHandler(() => signIn(null)), [])

  // Reopening the app mid-game goes straight back to the table.
  const userId = session?.user.id
  useEffect(() => {
    if (!userId) return
    let stale = false
    api.currentGame().then((game) => {
      if (stale || !game) return
      setCurrent(game)
      if (!codeFrom(location.pathname)) setView('game')
    }, () => {})
    return () => { stale = true }
  }, [userId])

  const enter = useCallback((game: Game) => {
    history.replaceState(null, '', '/')
    setInvite(null)
    setCurrent(game)
    setView('game')
  }, [])

  if (!session) return <Auth invited={!!invite} onSignIn={signIn} />
  if (view === 'stats') return <StatsScreen me={session.user} onBack={() => setView('home')} />
  if (view === 'game' && current) {
    return (
      <GameScreen
        key={current.id} initial={current} me={session.user}
        onHome={(over) => {
          setView('home')
          if (over) setCurrent(null)
          // Pick up the latest life totals in case they come back to it.
          else api.currentGame().then(setCurrent, () => {})
        }}
        onStats={() => { setCurrent(null); setView('stats') }}
      />
    )
  }
  return (
    <Home
      me={session.user} current={current} invite={invite} onEnter={enter}
      onDismissInvite={() => { history.replaceState(null, '', '/'); setInvite(null) }}
      onStats={() => setView('stats')}
      onLogOut={() => { api.logOut().catch(() => {}); signIn(null) }}
    />
  )
}
