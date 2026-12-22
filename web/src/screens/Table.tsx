import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Game, Player } from '../../../shared/types.ts'
import { api } from '../api.ts'
import { useAction, useTable } from '../hooks.ts'
import { Art, ErrorText, Sheet } from '../ui.tsx'

// Which way each seat faces, row by row, so everyone reads their own total
// upright from where they sit around a device lying flat.
const PORTRAIT: Record<number, number[][]> = {
  2: [[180], [0]], 3: [[90, -90], [0]], 4: [[90, -90], [90, -90]],
  5: [[90, -90], [90, -90], [0]], 6: [[90, -90], [90, -90], [90, -90]],
}
const LANDSCAPE: Record<number, number[][]> = {
  2: [[180], [0]], 3: [[180], [0, 0]], 4: [[180, 180], [0, 0]],
  5: [[180, 180], [0, 0, 0]], 6: [[180, 180, 180], [0, 0, 0]],
}

const landscape = matchMedia('(orientation: landscape)')
const useLandscape = () => useSyncExternalStore(
  (notify) => { landscape.addEventListener('change', notify); return () => landscape.removeEventListener('change', notify) },
  () => landscape.matches,
)

export function Table({ game, onHome }: { game: Game; onHome: (over: boolean) => void }) {
  const { table, change, offline } = useTable(game)
  const [menu, setMenu] = useState(false)
  // null: not swapping; '': waiting for the first seat; otherwise the first player picked.
  const [swapping, setSwapping] = useState<string | null>(null)
  const rows = (useLandscape() ? LANDSCAPE : PORTRAIT)[table.length]

  const seated = [...table].sort((a, b) => a.seat - b.seat)
    .map((s) => ({ ...game.players.find((p) => p.userId === s.userId)!, life: s.life, seat: s.seat }))
  const standing = seated.filter((p) => p.life > 0)
  const survivor = standing.length === 1 ? standing[0] : undefined

  const addLife = (userId: string, amount: number) =>
    change((t) => t.map((s) => s.userId === userId ? { ...s, life: s.life + amount } : s))

  const pickSeat = (userId: string) => {
    if (!swapping) { setSwapping(userId); return }
    change((t) => {
      const a = t.find((s) => s.userId === swapping)!, b = t.find((s) => s.userId === userId)!
      return t.map((s) => s === a ? { ...s, seat: b.seat } : s === b ? { ...s, seat: a.seat } : s)
    })
    setSwapping(null)
  }

  let next = 0
  return (
    <main className="table" onContextMenu={(e) => e.preventDefault()}>
      {rows.map((row, r) => (
        <div className="table-row" key={r}>
          {row.map((turn) => {
            const player = seated[next++]
            return <Seat key={player.userId} player={player} turn={turn} picked={swapping === player.userId}
              onLife={(n) => addLife(player.userId, n)}
              onPick={swapping === null ? undefined : () => pickSeat(player.userId)} />
          })}
        </div>
      ))}
      <button className={`hub ${survivor ? 'over' : ''}`} onClick={() => swapping === null ? setMenu(true) : setSwapping(null)}>
        {swapping !== null ? (swapping ? 'Tap the other seat' : 'Tap two seats to swap') : survivor ? 'End game' : 'Menu'}
      </button>
      {offline && <p className="offline" role="status">Offline. Life totals will sync when you reconnect.</p>}
      {menu && (
        <Sheet title="Game" onClose={() => setMenu(false)}>
          <EndGame game={game} suggested={survivor?.userId} onFinish={(winnerId) => api.finish(game.id, winnerId, table)} />
          <hr />
          <button onClick={() => { setMenu(false); setSwapping('') }}>Swap seats</button>
          {/* Leaving offline would drop totals that have not been sent yet. */}
          <button disabled={offline} onClick={() => onHome(false)}>Leave table for now</button>
          <Abandon onAbandon={async () => { await api.leave(game.id); onHome(true) }} />
        </Sheet>
      )}
    </main>
  )
}

function EndGame({ game, suggested, onFinish }: {
  game: Game; suggested?: string; onFinish: (winnerId: string | null) => Promise<unknown>
}) {
  const [choice, setChoice] = useState(suggested)
  const { busy, error, run } = useAction()
  const winner = game.players.find((p) => p.userId === choice)
  return (
    <>
      <fieldset className="winners">
        <legend>Who won?</legend>
        {game.players.map((p) => (
          <label key={p.userId} className="row">
            <input type="radio" name="winner" checked={choice === p.userId} onChange={() => setChoice(p.userId)} />
            <Art commander={p.commander} /><span><strong>{p.username}</strong><small>{p.commander.name}</small></span>
          </label>
        ))}
        <label className="row">
          <input type="radio" name="winner" checked={choice === 'draw'} onChange={() => setChoice('draw')} />
          <span><strong>Nobody, it’s a draw</strong></span>
        </label>
      </fieldset>
      <ErrorText>{error}</ErrorText>
      <button className="primary" disabled={!choice || busy} onClick={() => run(() => onFinish(winner?.userId ?? null))}>
        {winner ? `Record win for ${winner.username}` : choice ? 'Record a draw' : 'Choose a result'}
      </button>
    </>
  )
}

function Abandon({ onAbandon }: { onAbandon: () => Promise<void> }) {
  const { busy, error, run } = useAction()
  return (
    <>
      <ErrorText>{error}</ErrorText>
      <button className="text" disabled={busy}
        onClick={() => { if (confirm('Abandon this game? Nothing will be recorded.')) void run(onAbandon) }}>
        Abandon without recording
      </button>
    </>
  )
}

function Seat({ player, turn, picked, onLife, onPick }: {
  player: Player; turn: number; picked: boolean; onLife: (amount: number) => void; onPick?: () => void
}) {
  // The running change, such as "−7", shown until two seconds after the last tap.
  const [recent, setRecent] = useState(0)
  useEffect(() => {
    if (!recent) return
    const timer = setTimeout(() => setRecent(0), 2000)
    return () => clearTimeout(timer)
  }, [recent])
  const add = (amount: number) => { onLife(amount); setRecent((n) => n + amount) }

  return (
    <section className={`seat ${player.life <= 0 ? 'out' : ''} ${picked ? 'picked' : ''}`} aria-label={player.username}>
      <div className={`seat-face ${turn % 180 ? 'sideways' : ''}`} style={{ '--turn': `${turn}deg` }}>
        <Art commander={player.commander} className="cover" />
        <LifeButton sign={-1} name={player.username} onChange={add} />
        <LifeButton sign={1} name={player.username} onChange={add} />
        <output className="life">{player.life}</output>
        {recent !== 0 && <span className="recent">{recent > 0 ? `+${recent}` : `−${-recent}`}</span>}
        <span className="nameplate"><Art commander={player.commander} />{player.username}</span>
        {onPick && <button className="pick" onClick={onPick} aria-label={`Swap ${player.username}`} />}
      </div>
    </section>
  )
}

/** Tap for 1, hold for 10 and keep holding to repeat. */
function LifeButton({ sign, name, onChange }: { sign: 1 | -1; name: string; onChange: (amount: number) => void }) {
  const timer = useRef<ReturnType<typeof setInterval>>(undefined)
  const held = useRef(false)
  const latest = useRef(onChange)
  latest.current = onChange
  const stop = () => { clearInterval(timer.current); timer.current = undefined }
  useEffect(() => stop, [])

  return (
    <button
      className={sign > 0 ? 'plus' : 'minus'}
      aria-label={`${sign > 0 ? 'Raise' : 'Lower'} ${name}'s life`}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        stop()
        held.current = false
        timer.current = setInterval(() => { held.current = true; latest.current(sign * 10) }, 550)
      }}
      onPointerUp={() => {
        const pressed = timer.current !== undefined
        stop()
        if (pressed && !held.current) onChange(sign)
      }}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onClick={(e) => { if (e.detail === 0) onChange(sign) }} // keyboard and screen readers
    >
      <span aria-hidden="true">{sign > 0 ? '+' : '−'}</span>
    </button>
  )
}
