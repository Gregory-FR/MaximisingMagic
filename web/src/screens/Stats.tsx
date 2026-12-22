import { useEffect, useState } from 'react'
import type { Stats, User } from '../../../shared/types.ts'
import { api } from '../api.ts'
import { useAction } from '../hooks.ts'
import { Art, ErrorText } from '../ui.tsx'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const rate = ({ wins, games }: { wins: number; games: number }) => games ? Math.round((wins / games) * 100) : 0

export function StatsScreen({ me, onBack }: { me: User; onBack: () => void }) {
  const [stats, setStats] = useState<Stats | null>(null)
  const { error, run } = useAction()
  const load = () => run(async () => setStats(await api.stats()))
  useEffect(() => { void load() }, [])

  const played = stats?.standings.filter((s) => s.games) ?? []
  const [first, second] = played
  const headline = !first?.wins ? 'No winner yet'
    : first.wins === second?.wins ? 'It’s tied at the top'
    : first.userId === me.id ? 'You win the most' : `${first.username} wins the most`

  return (
    <main className="page">
      <header className="bar"><span>Standings</span><button className="text" onClick={onBack}>Back</button></header>
      <ErrorText>{error}</ErrorText>
      {error && <button onClick={load}>Try again</button>}
      {!stats && !error && <p>Loading…</p>}
      {stats && !played.length && <><h1>No games yet</h1><p>Finish a game and the standings start here.</p></>}
      {stats && played.length > 0 && <>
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
          {stats.decks.map((d) => (
            <li key={d.deckId} className="row">
              <Art commander={d.commander} />
              <span><strong>{d.name}</strong><small>{plural(d.wins, 'win')} in {plural(d.games, 'game')}</small></span>
              <output>{rate(d)}%</output>
            </li>
          ))}
        </ul>
        <h2>Recent games</h2>
        <ul className="players">
          {stats.recent.map((g) => {
            const winner = g.players.find((p) => p.userId === g.winnerId)
            const others = g.players.filter((p) => p !== winner).map((p) => p.username).join(', ')
            return (
              <li key={g.id} className="row">
                {winner ? <Art commander={winner.commander} /> : <span className="art" aria-hidden="true">=</span>}
                <span><strong>{winner ? `${winner.username} won` : 'Draw'}</strong><small>{winner ? `against ${others}` : others}{g.finalTurn && `. Ended on turn ${g.finalTurn}.`}</small></span>
                <time dateTime={new Date(g.finishedAt).toISOString()}>
                  {new Date(g.finishedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                </time>
              </li>
            )
          })}
        </ul>
      </>}
    </main>
  )
}
