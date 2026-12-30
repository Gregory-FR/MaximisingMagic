import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { MAX_PLAYERS, MIN_PLAYERS, type Game, type User } from '../../../shared/types.ts'
import { api } from '../api.ts'
import { joinLink } from '../code.ts'
import { useAction } from '../hooks.ts'
import { Art, ErrorText } from '../ui.tsx'

export function Lobby({ game, me, onHome, onStarted }: {
  game: Game; me: User; onHome: () => void; onStarted: (game: Game) => void
}) {
  const [qr, setQr] = useState('')
  const { busy, error, run } = useAction()
  const isHost = game.hostId === me.id
  const host = game.players.find((p) => p.userId === game.hostId)!

  useEffect(() => {
    if (isHost) void QRCode.toString(joinLink(game.code), { type: 'svg', margin: 2 }).then(setQr)
  }, [game.code, isHost])

  const leave = () => run(async () => { await api.leave(game.id); onHome() })

  return (
    <main className="page lobby">
      <div>
        {isHost ? <>
          <h1>Scan to join</h1>
          <div className="qr" role="img" aria-label={`QR code to join game ${game.code}`} dangerouslySetInnerHTML={{ __html: qr }} />
          <p className="code">{game.code}</p>
        </> : <>
          <h1>You’re in</h1>
          <p>Waiting for {host.username} to start the game.</p>
        </>}
      </div>
      <div>
        <h2>{game.players.length} of up to {MAX_PLAYERS} players</h2>
        <ul className="players">
          {game.players.map((p) => (
            <li key={p.userId} className="row">
              <Art commander={p.commander} />
              <span><strong>{p.username}{p.userId === me.id && ' (you)'}</strong><small>{p.commander.name}</small></span>
            </li>
          ))}
        </ul>
        <ErrorText>{error}</ErrorText>
        {isHost && (
          <button className="primary start" disabled={busy || game.players.length < MIN_PLAYERS} onClick={() => run(async () => onStarted(await api.start(game.id)))}>
            {game.players.length < MIN_PLAYERS ? 'Waiting for players…' : `Start with ${game.players.length} players`}
          </button>
        )}
        <button className="text" disabled={busy} onClick={leave}>{isHost ? 'Cancel game' : 'Leave game'}</button>
      </div>
    </main>
  )
}
