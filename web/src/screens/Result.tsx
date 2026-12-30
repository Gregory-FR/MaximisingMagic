import { useState, type FormEvent } from 'react'
import { MAX_TURN, type Game, type User } from '../../../shared/types.ts'
import { useAction } from '../hooks.ts'
import { Art, ErrorText, Unsent } from '../ui.tsx'

export function Result({ game, me, onTurn, onHome, onStats }: {
  game: Game; me: User; onTurn: (turn: number) => Promise<unknown>; onHome: () => void; onStats: () => void
}) {
  const [skipped, setSkipped] = useState(false)
  const winner = game.players.find((p) => p.userId === game.winnerId)
  const askTurn = !skipped && game.finalTurn === null && (game.hostId === me.id || winner?.userId === me.id)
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
        <Unsent />
        {askTurn ? <FinalTurn onSave={onTurn} onSkip={() => setSkipped(true)} /> : <>
          {game.finalTurn && <p>Ended on turn {game.finalTurn}.</p>}
          <button className="primary" onClick={onHome}>Play another</button>
          <button onClick={onStats}>See standings</button>
        </>}
      </div>
    </main>
  )
}

function FinalTurn({ onSave, onSkip }: { onSave: (turn: number) => Promise<unknown>; onSkip: () => void }) {
  const [turn, setTurn] = useState('')
  const { busy, error, run } = useAction()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void run(() => onSave(Number(turn)))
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
