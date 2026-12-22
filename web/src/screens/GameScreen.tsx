import { useState, type FormEvent } from 'react'
import { isOut, MAX_TURN, type Game, type User } from '../../../shared/types.ts'
import { api } from '../api.ts'
import { useAction, useKeepAwake, useLiveGame } from '../hooks.ts'
import { Art, Badges, ErrorText } from '../ui.tsx'
import { Lobby } from './Lobby.tsx'
import { Table } from './Table.tsx'

interface Props { initial: Game; me: User; onHome: (over: boolean) => void; onStats: () => void }

export function GameScreen({ initial, me, onHome, onStats }: Props) {
  const game = useLiveGame(initial)
  const [skipped, setSkipped] = useState(false)
  useKeepAwake()
  const isHost = game.hostId === me.id

  if (game.status === 'lobby') return <Lobby game={game} me={me} onHome={onHome} />
  if (game.status === 'active') {
    return isHost ? <Table game={game} onHome={onHome} /> : <Follow game={game} me={me} onHome={onHome} />
  }
  if (game.status === 'cancelled') {
    return (
      <main className="page centred">
        <h1>Game called off</h1>
        <p>{isHost ? 'Nothing was recorded.' : 'The host ended it without recording a result.'}</p>
        <button className="primary" onClick={() => onHome(true)}>Back to your decks</button>
      </main>
    )
  }

  const winner = game.players.find((p) => p.userId === game.winnerId)
  // The host is asked too, as the winner may not have their own phone to hand.
  const askTurn = !skipped && game.finalTurn === null && (isHost || winner?.userId === me.id)
  return (
    <main className="home">
      <section className="hero result">
        {winner && <Art commander={winner.commander} className="cover" />}
        <div className="hero-text">
          <h1>{!winner ? 'It’s a draw' : winner.userId === me.id ? 'You win!' : `${winner.username} wins`}</h1>
          {winner && <p>{winner.commander.name}</p>}
          {winner?.commander.artist && <p className="credit">Art by {winner.commander.artist}</p>}
        </div>
      </section>
      <div className="actions">
        {askTurn ? <FinalTurn game={game} onSkip={() => setSkipped(true)} /> : <>
          {game.finalTurn && <p>Ended on turn {game.finalTurn}.</p>}
          <button className="primary" onClick={() => onHome(true)}>Play another</button>
          <button onClick={onStats}>See standings</button>
        </>}
      </div>
    </main>
  )
}

function FinalTurn({ game, onSkip }: { game: Game; onSkip: () => void }) {
  const [turn, setTurn] = useState('')
  const { busy, error, run } = useAction()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void run(() => api.saveTurn(game.id, Number(turn)))
  }
  return (
    <form onSubmit={submit}>
      <label>What turn did the game end on? (optional)
        <input id="final-turn" type="number" inputMode="numeric" min={1} max={MAX_TURN} step={1} required
          value={turn} onChange={(e) => setTurn(e.target.value)} />
      </label>
      <ErrorText>{error}</ErrorText>
      <button className="primary" disabled={busy}>Save turn</button>
      <button type="button" className="text" onClick={onSkip}>Skip</button>
    </form>
  )
}

/** What everyone except the hub sees during play. */
function Follow({ game, me, onHome }: Pick<Props, 'me' | 'onHome'> & { game: Game }) {
  const host = game.players.find((p) => p.userId === game.hostId)!
  return (
    <main className="page">
      <header className="bar"><h1>Game on</h1><button className="text" onClick={() => onHome(false)}>Home</button></header>
      <p>Life is tracked on {host.username}’s device.</p>
      <ul className="players">
        {game.players.map((p) => (
          <li key={p.userId} className={`row ${isOut(p) ? 'out' : ''}`}>
            <Art commander={p.commander} />
            <span><strong>{p.username}{p.userId === me.id && ' (you)'}</strong><small>{p.commander.name}</small>
              <span className="badges"><Badges player={p} players={game.players} /></span></span>
            <output>{p.life}</output>
          </li>
        ))}
      </ul>
    </main>
  )
}
