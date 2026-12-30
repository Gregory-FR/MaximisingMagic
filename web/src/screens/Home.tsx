import { useEffect, useState } from 'react'
import { STARTING_LIFE, type Deck, type Game, type User } from '../../../shared/types.ts'
import { api } from '../api.ts'
import type { HubGame } from '../hub.ts'
import { useAction } from '../hooks.ts'
import { Art, ErrorText, Unsent } from '../ui.tsx'
import { DeckForm } from './DeckForm.tsx'
import { Scanner } from './Scanner.tsx'

interface Props {
  me: User
  current: Game | null
  hub: HubGame | null
  invite: string | null
  onEnter: (game: Game) => void
  onHosted: (game: Game) => void
  onReturnToHub: () => void
  onDismissInvite: () => void
  onStats: () => void
  onLogOut: () => void
}

export function Home({ me, current, hub, invite, onEnter, onHosted, onReturnToHub, onDismissInvite, onStats, onLogOut }: Props) {
  const [decks, setDecks] = useState<Deck[] | null>(() => JSON.parse(localStorage.getItem(`decks:${me.id}`) ?? 'null'))
  const [selected, setSelected] = useState(() => localStorage.getItem('deck'))
  const [life, setLife] = useState(() => Number(localStorage.getItem('life')) || 40)
  const [open, setOpen] = useState<'deck' | 'scan' | null>(null)
  const loading = useAction()
  const { busy, error, run } = useAction()

  const load = () => loading.run(async () => setDecks(await api.decks()))
  useEffect(() => { void load() }, [])
  useEffect(() => { if (decks) localStorage.setItem(`decks:${me.id}`, JSON.stringify(decks)) }, [decks])

  const deck = decks?.find((d) => d.id === selected) ?? decks?.[0]
  const select = (id: string) => { localStorage.setItem('deck', id); setSelected(id) }

  const host = () => {
    if ((hub || (current?.hostId === me.id && current.status === 'active')) &&
      !confirm('You are already hosting a game. Abandon it and host a new one?')) return
    void run(async () => onHosted(await api.host(deck!.id, life)))
  }
  const join = (code: string) => { setOpen(null); void run(async () => onEnter(await api.join(code, deck!.id))) }
  const remove = () => {
    if (!confirm(`Remove ${deck!.name}? Games it has played still count.`)) return
    void run(async () => { await api.removeDeck(deck!.id); setDecks(decks!.filter((d) => d !== deck)) })
  }

  if (!decks) {
    return (
      <main className="page centred">
        <ErrorText>{loading.error}</ErrorText>
        {loading.error ? <button onClick={load}>Try again</button> : <p>Loading your decks…</p>}
      </main>
    )
  }

  return (
    <main className="home">
      <section className="hero">
        {deck && <Art commander={deck.commander} className="cover" />}
        <header className="bar">
          <span>{me.username}</span>
          <nav><button className="text" onClick={onStats}>Standings</button><button className="text" onClick={onLogOut}>Log out</button></nav>
        </header>
        <div className="hero-text">
          {deck ? <>
            <h1>{deck.name}</h1>
            {deck.commander.name !== deck.name && <p>{deck.commander.name}</p>}
            {deck.commander.artist && <p className="credit">Art by {deck.commander.artist}</p>}
          </> : <>
            <h1>Add your first deck</h1>
            <p>Your commander becomes your icon at the table.</p>
          </>}
        </div>
      </section>

      <div className="decks" role="group" aria-label="Choose a deck">
        {decks.map((d) => (
          <button key={d.id} className="deck" aria-pressed={d === deck} onClick={() => select(d.id)}>
            <Art commander={d.commander} /><span>{d.name}</span>
          </button>
        ))}
        <button className="deck" onClick={() => setOpen('deck')}><span className="art add" aria-hidden="true">+</span><span>Add deck</span></button>
      </div>

      <div className="actions">
        <Unsent />
        <ErrorText>{error}</ErrorText>
        {invite ? <>
          <button className="primary" disabled={!deck || busy} onClick={() => join(invite)}>
            {deck ? `Join game ${invite}` : `Add a deck to join ${invite}`}
          </button>
          <button className="text" onClick={onDismissInvite}>Not now</button>
        </> : <>
          {hub && <button className="resume" onClick={onReturnToHub}>Return to the table</button>}
          {current && <button className="resume" onClick={() => onEnter(current)}>Return to your game</button>}
          <button className="primary" disabled={!deck || busy} onClick={host}>Host game</button>
          <button disabled={!deck || busy} onClick={() => setOpen('scan')}>Scan to join</button>
          <fieldset className="segments">
            <legend>Starting life when you host</legend>
            {STARTING_LIFE.map((n) => (
              <label key={n}>
                <input type="radio" name="life" checked={n === life}
                  onChange={() => { localStorage.setItem('life', String(n)); setLife(n) }} />{n}
              </label>
            ))}
          </fieldset>
          {deck && <button className="text" disabled={busy} onClick={remove}>Remove this deck</button>}
        </>}
      </div>

      {open === 'deck' && <DeckForm onClose={() => setOpen(null)}
        onAdded={(d) => { setDecks([d, ...decks]); select(d.id); setOpen(null) }} />}
      {open === 'scan' && <Scanner onClose={() => setOpen(null)} onCode={join} />}
    </main>
  )
}
