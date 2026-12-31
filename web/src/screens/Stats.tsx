import { useEffect, useState } from 'react'
import { HISTORY_PAGE, type PastGame, type Stats, type User } from '../../../shared/types.ts'
import { api } from '../api.ts'
import { useAction } from '../hooks.ts'
import { Art, ErrorText, Unsent, useOutbox } from '../ui.tsx'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const rate = ({ wins, games }: { wins: number; games: number }) => games ? Math.round((wins / games) * 100) : 0
const day = (time: number) => new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

interface Saved { stats: Stats; history: PastGame[] }

export function StatsScreen({ me, onBack }: { me: User; onBack: () => void }) {
  const key = `results:${me.id}`
  const [data, setData] = useState<Saved | null>(() => JSON.parse(localStorage.getItem(key) ?? 'null'))
  const [more, setMore] = useState(false)
  const { error, run } = useAction()
  const older = useAction()
  const waiting = useOutbox().length

  const load = () => run(async () => {
    const [stats, history] = await Promise.all([api.stats(), api.history()])
    localStorage.setItem(key, JSON.stringify({ stats, history }))
    setData({ stats, history })
    setMore(history.length === HISTORY_PAGE)
  })
  useEffect(() => { void load() }, [waiting])
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  const loadOlder = () => older.run(async () => {
    const page = await api.history(data!.history.at(-1)!.finishedAt)
    setData({ ...data!, history: [...data!.history, ...page] })
    setMore(page.length === HISTORY_PAGE)
  })

  const played = data?.stats.standings.filter((s) => s.games) ?? []
  const [first, second] = played
  const headline = !first?.wins ? 'No winner yet'
    : first.wins === second?.wins ? 'It’s tied at the top'
    : first.userId === me.id ? 'You win the most' : `${first.username} wins the most`

  return (
    <main className="page">
      <header className="bar"><span>Standings</span><button className="text" onClick={onBack}>Back</button></header>
      <Unsent />
      <ErrorText>{error && data ? `${error} Showing what was saved on this device.` : error}</ErrorText>
      {error && <button onClick={load}>Try again</button>}
      {!data && !error && <p>Loading…</p>}
      {data && !played.length && <><h1>No games yet</h1><p>Finish a game and the standings start here.</p></>}
      {data && played.length > 0 && <>
        <h1>{headline}</h1>
        <ol className="standings">
          {played.map((s) => (
            <li key={s.userId}>
              <strong>{s.username}{s.userId === me.id && ' (you)'}</strong>
              <span className="wins">{s.wins}</span>
              <span className="track"><span style={{ width: `${(s.wins / Math.max(first.wins, 1)) * 100}%` }} /></span>
              <small>{plural(s.wins, 'win')} in {plural(s.games, 'game')}, {rate(s)}%</small>
            </li>
          ))}
        </ol>
        <h2>Your decks</h2>
        <ul className="players">
          {data.stats.decks.map((d) => (
            <li key={d.deckId} className="row">
              <Art commander={d.commander} />
              <span><strong>{d.name}</strong><small>{plural(d.wins, 'win')} in {plural(d.games, 'game')}</small></span>
              <output>{rate(d)}%</output>
            </li>
          ))}
        </ul>
        <h2>Game history</h2>
        <ul className="history">
          {data.history.map((g) => <Past key={g.id} game={g} me={me} />)}
        </ul>
        <ErrorText>{older.error}</ErrorText>
        {more && <button disabled={older.busy} onClick={loadOlder}>Show older games</button>}
      </>}
    </main>
  )
}

function Past({ game, me }: { game: PastGame; me: User }) {
  const winner = game.players.find((p) => p.userId === game.winnerId)
  return (
    <li>
      <header>
        <strong>{!winner ? 'Draw' : winner.userId === me.id ? 'You won' : `${winner.username} won`}</strong>
        <small>
          <time dateTime={new Date(game.finishedAt).toISOString()}>{day(game.finishedAt)}</time>
          {game.finalTurn && `, turn ${game.finalTurn}`}
        </small>
      </header>
      <ul>
        {game.players.map((p) => (
          <li key={p.userId} className="row">
            <Art commander={p.commander} />
            <span><strong>{p.userId === me.id ? 'You' : p.username}</strong><small>{p.deckName}</small></span>
          </li>
        ))}
      </ul>
    </li>
  )
}
