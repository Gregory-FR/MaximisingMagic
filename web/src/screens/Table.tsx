import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  isOut, LETHAL_COMMANDER_DAMAGE, LETHAL_POISON, type Game, type Player, type Seat as SeatState,
} from '../../../shared/types.ts'
import { Art, Badges, PoisonDrop, Sheet } from '../ui.tsx'

// Which way each seat faces, row by row, so everyone reads their own total
// upright from where they sit around a device lying flat.
const PORTRAIT: Record<number, number[][]> = {
  2: [[180], [0]], 3: [[90, -90], [0]], 4: [[90, -90], [90, -90]],
}
const LANDSCAPE: Record<number, number[][]> = {
  2: [[180], [0]], 3: [[180], [0, 0]], 4: [[180, 180], [0, 0]],
}

const landscape = matchMedia('(orientation: landscape)')
const useLandscape = () => useSyncExternalStore(
  (notify) => { landscape.addEventListener('change', notify); return () => landscape.removeEventListener('change', notify) },
  () => landscape.matches,
)

type Seated = Player & SeatState

export function Table({ game, table, onChange: change, onFinish, onAbandon, onHome }: {
  game: Game; table: SeatState[]; onChange: (update: (table: SeatState[]) => SeatState[]) => void
  onFinish: (winnerId: string | null) => void; onAbandon: () => void; onHome: () => void
}) {
  const [menu, setMenu] = useState(false)
  /** Whose damage window is open, and which way they are facing. */
  const [counting, setCounting] = useState<{ userId: string; turn: number } | null>(null)
  // null: not swapping; '': waiting for the first seat; otherwise the first player picked.
  const [swapping, setSwapping] = useState<string | null>(null)
  const rows = (useLandscape() ? LANDSCAPE : PORTRAIT)[table.length]

  const seated = [...table].sort((a, b) => a.seat - b.seat)
    .map((s) => ({ ...game.players.find((p) => p.userId === s.userId)!, ...s }))
  const standing = seated.filter((p) => !isOut(p))
  const survivor = standing.length === 1 ? standing[0] : undefined

  const update = (userId: string, edit: (s: SeatState) => SeatState) =>
    change((t) => t.map((s) => s.userId === userId ? edit(s) : s))
  const addLife = (userId: string, amount: number) => update(userId, (s) => ({ ...s, life: s.life + amount }))
  const addPoison = (userId: string, amount: number) =>
    update(userId, (s) => ({ ...s, poison: Math.max(0, s.poison + amount) }))
  // Commander damage is also ordinary damage, so life moves with it.
  const addDamage = (userId: string, from: string, amount: number) => update(userId, (s) => {
    const before = s.commanderDamage[from] ?? 0
    const after = Math.max(0, before + amount)
    return { ...s, life: s.life - (after - before), commanderDamage: { ...s.commanderDamage, [from]: after } }
  })

  const pickSeat = (userId: string) => {
    if (!swapping) { setSwapping(userId); return }
    change((t) => {
      const a = t.find((s) => s.userId === swapping)!, b = t.find((s) => s.userId === userId)!
      return t.map((s) => s === a ? { ...s, seat: b.seat } : s === b ? { ...s, seat: a.seat } : s)
    })
    setSwapping(null)
  }

  const counted = counting && seated.find((p) => p.userId === counting.userId)

  let next = 0
  return (
    <main className="table" onContextMenu={(e) => e.preventDefault()}>
      {rows.map((row, r) => (
        <div className="table-row" key={r}>
          {row.map((turn) => {
            const player = seated[next++]
            return <Seat key={player.userId} player={player} players={game.players} turn={turn} picked={swapping === player.userId}
              onLife={(n) => addLife(player.userId, n)}
              onCounters={() => setCounting({ userId: player.userId, turn })}
              onPick={swapping === null ? undefined : () => pickSeat(player.userId)} />
          })}
        </div>
      ))}
      <button className={`hub ${survivor ? 'over' : ''}`} onClick={() => swapping === null ? setMenu(true) : setSwapping(null)}>
        {swapping !== null ? (swapping ? 'Tap the other seat' : 'Tap two seats to swap') : survivor ? 'End game' : 'Menu'}
      </button>
      {counting && counted && (
        <Counters player={counted} opponents={seated.filter((p) => p !== counted)}
          turn={counting.turn} onClose={() => setCounting(null)}
          onDamage={(from, n) => addDamage(counted.userId, from, n)} onPoison={(n) => addPoison(counted.userId, n)} />
      )}
      {menu && (
        <Sheet title="Game" onClose={() => setMenu(false)}>
          <EndGame game={game} suggested={survivor?.userId} onFinish={onFinish} />
          <hr />
          <button onClick={() => { setMenu(false); setSwapping('') }}>Swap seats</button>
          <button onClick={onHome}>Leave table for now</button>
          <button className="text" onClick={() => { if (confirm('Abandon this game? Nothing will be recorded.')) onAbandon() }}>
            Abandon without recording
          </button>
        </Sheet>
      )}
    </main>
  )
}

function EndGame({ game, suggested, onFinish }: {
  game: Game; suggested?: string; onFinish: (winnerId: string | null) => void
}) {
  const [choice, setChoice] = useState(suggested)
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
      <button className="primary" disabled={!choice} onClick={() => onFinish(winner?.userId ?? null)}>
        {winner ? `Record win for ${winner.username}` : choice ? 'Record a draw' : 'Choose a result'}
      </button>
    </>
  )
}

function Seat({ player, players, turn, picked, onLife, onCounters, onPick }: {
  player: Seated; players: Player[]; turn: number; picked: boolean
  onLife: (amount: number) => void; onCounters: () => void; onPick?: () => void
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
    <section className={`seat ${isOut(player) ? 'out' : ''} ${picked ? 'picked' : ''}`} aria-label={player.username}>
      <div className={`seat-face ${turn % 180 ? 'sideways' : ''}`} style={{ '--turn': `${turn}deg` }}>
        <Art commander={player.commander} className="cover" />
        <StepButton sign={-1} className="minus" label={`Lower ${player.username}'s life`} onChange={add} />
        <StepButton sign={1} className="plus" label={`Raise ${player.username}'s life`} onChange={add} />
        <output className="life">{player.life}</output>
        {recent !== 0 && <span className="recent">{recent > 0 ? `+${recent}` : `−${-recent}`}</span>}
        <button className="nameplate" onClick={onCounters} aria-label={`${player.username}'s commander damage and poison`}>
          <span className="add-icon"><Art commander={player.commander} /><b aria-hidden="true">+</b></span>
          <span className="who">{player.username}</span>
          <Badges player={player} players={players} />
        </button>
        {onPick && <button className="pick" onClick={onPick} aria-label={`Swap ${player.username}`} />}
      </div>
    </section>
  )
}

/** Commander damage and poison for one player, turned to face them. */
function Counters({ player, opponents, turn, onDamage, onPoison, onClose }: {
  player: Seated; opponents: Player[]; turn: number
  onDamage: (from: string, amount: number) => void; onPoison: (amount: number) => void; onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} className={`counters ${turn % 180 ? 'sideways' : ''}`} aria-label={`${player.username}'s commander damage and poison`}
      style={{ '--turn': `${turn}deg`, '--tiles': opponents.length + 1 }}
      onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="counters-body">
        <header>
          <Art commander={player.commander} />
          <h2>{player.username}</h2>
          <output>{player.life} life</output>
          <button className="done" onClick={onClose}>Done</button>
        </header>
        <div className="tiles">
          {opponents.map((p) => (
            <Tile key={p.userId} label={p.username} what={`commander damage from ${p.username}`}
              value={player.commanderDamage[p.userId] ?? 0} lethal={LETHAL_COMMANDER_DAMAGE}
              onChange={(n) => onDamage(p.userId, n)}><Art commander={p.commander} className="cover" /></Tile>
          ))}
          <Tile label="Poison" what="poison" value={player.poison} lethal={LETHAL_POISON} onChange={onPoison}><PoisonDrop /></Tile>
        </div>
      </div>
    </dialog>
  )
}

function Tile({ label, what, value, lethal, onChange, children }: {
  label: string; what: string; value: number; lethal: number; onChange: (amount: number) => void; children: ReactNode
}) {
  return (
    <section className={`tile ${value >= lethal ? 'lethal' : ''}`} aria-label={label}>
      <div className="tile-art">
        {children}
        <span className="who">{label}</span>
        <output>{value}<small>/ {lethal}</small></output>
      </div>
      <StepButton sign={-1} label={`Less ${what}`} disabled={value === 0} onChange={onChange} />
      <StepButton sign={1} label={`More ${what}`} onChange={onChange} />
    </section>
  )
}

/** Tap for 1, hold for 10 and keep holding to repeat. */
function StepButton({ sign, label, className, disabled, onChange }: {
  sign: 1 | -1; label: string; className?: string; disabled?: boolean; onChange: (amount: number) => void
}) {
  const timer = useRef<ReturnType<typeof setInterval>>(undefined)
  const held = useRef(false)
  const latest = useRef(onChange)
  latest.current = onChange
  const stop = () => { clearInterval(timer.current); timer.current = undefined }
  useEffect(() => stop, [])
  // A button disabled mid-hold never hears the finger lift.
  useEffect(() => { if (disabled) stop() }, [disabled])

  return (
    <button
      className={className}
      aria-label={label}
      disabled={disabled}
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
