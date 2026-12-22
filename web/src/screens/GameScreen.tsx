import { isOut, type Game, type User } from '../../../shared/types.ts'
import { useKeepAwake, useLiveGame } from '../hooks.ts'
import { Art, Badges } from '../ui.tsx'
import { Lobby } from './Lobby.tsx'
import { Table } from './Table.tsx'

interface Props { initial: Game; me: User; onHome: (over: boolean) => void; onStats: () => void }

export function GameScreen({ initial, me, onHome, onStats }: Props) {
  const game = useLiveGame(initial)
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
        <button className="primary" onClick={() => onHome(true)}>Play another</button>
        <button onClick={onStats}>See standings</button>
      </div>
    </main>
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
