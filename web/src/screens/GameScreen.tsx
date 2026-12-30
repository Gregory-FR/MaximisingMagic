import type { Game, User } from '../../../shared/types.ts'
import { api } from '../api.ts'
import { useAction, useKeepAwake, useLiveGame } from '../hooks.ts'
import { Art, ErrorText } from '../ui.tsx'
import { Lobby } from './Lobby.tsx'
import { Result } from './Result.tsx'

interface Props {
  initial: Game; me: User; onHome: () => void; onStats: () => void
  /** This device becomes the hub for a started game. */
  onHub: (game: Game) => void
}

export function GameScreen({ initial, me, onHome, onStats, onHub }: Props) {
  const game = useLiveGame(initial)
  useKeepAwake()
  const isHost = game.hostId === me.id

  if (game.status === 'lobby') return <Lobby game={game} me={me} onHome={onHome} onStarted={onHub} />
  if (game.status === 'active') {
    return isHost ? <TakeOver game={game} onHub={onHub} onHome={onHome} /> : <Playing game={game} me={me} onHome={onHome} />
  }
  if (game.status === 'finished') {
    return <Result game={game} me={me} onHome={onHome} onStats={onStats} onTurn={(turn) => api.saveTurn(game.id, turn)} />
  }
  return (
    <main className="page centred">
      <h1>Game called off</h1>
      <p>{isHost ? 'Nothing was recorded.' : 'The host ended it without recording a result.'}</p>
      <button className="primary" onClick={onHome}>Back to your decks</button>
    </main>
  )
}

function Playing({ game, me, onHome }: { game: Game; me: User; onHome: () => void }) {
  const host = game.players.find((p) => p.userId === game.hostId)!
  return (
    <main className="page">
      <header className="bar"><h1>Game on</h1><button className="text" onClick={onHome}>Home</button></header>
      <p>Track life on {host.username}’s device. You can close this; the result will be in your history.</p>
      <ul className="players">
        {game.players.map((p) => (
          <li key={p.userId} className="row">
            <Art commander={p.commander} />
            <span><strong>{p.username}{p.userId === me.id && ' (you)'}</strong><small>{p.deckName}</small></span>
          </li>
        ))}
      </ul>
    </main>
  )
}

function TakeOver({ game, onHub, onHome }: { game: Game; onHub: (game: Game) => void; onHome: () => void }) {
  const { busy, error, run } = useAction()
  return (
    <main className="page centred">
      <h1>This game is on another device</h1>
      <p>Its life totals are kept on the device that started it. If you can’t use that one, continue here with everyone back at {game.startingLife}.</p>
      <ErrorText>{error}</ErrorText>
      <button className="primary" onClick={onHome}>Back to your decks</button>
      <button onClick={() => onHub(game)}>Continue here from {game.startingLife}</button>
      <button className="text" disabled={busy}
        onClick={() => { if (confirm('Abandon this game? Nothing will be recorded.')) void run(async () => { await api.leave(game.id); onHome() }) }}>
        Abandon without recording
      </button>
    </main>
  )
}
