import { useEffect, useRef, type ReactNode } from 'react'
import type { Commander, Player } from '../../shared/types.ts'

/** A commander's art, or their initial when there is none. */
export function Art({ commander, className = '' }: { commander: Commander; className?: string }) {
  return (
    <span className={`art ${className}`} aria-hidden="true">
      {commander.name[0]}
      {commander.image && <img src={commander.image} alt="" draggable={false} onError={(e) => { e.currentTarget.hidden = true }} />}
    </span>
  )
}

export const PoisonDrop = () => (
  <svg className="drop" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0c0-4-4-8-7-13z" />
  </svg>
)

/** The commander damage and poison a player has taken so far; nothing while it is all zero. */
export function Badges({ player, players }: { player: Player; players: Player[] }) {
  return (
    <>
      {players.filter((p) => player.commanderDamage[p.userId]).map((p) => (
        <span key={p.userId} className="badge" role="img" aria-label={`${player.commanderDamage[p.userId]} commander damage from ${p.username}`}>
          <Art commander={p.commander} />{player.commanderDamage[p.userId]}
        </span>
      ))}
      {player.poison > 0 && (
        <span className="badge" role="img" aria-label={`${player.poison} poison`}><PoisonDrop />{player.poison}</span>
      )}
    </>
  )
}

export const ErrorText = ({ children }: { children: string }) =>
  children ? <p className="error" role="alert">{children}</p> : null

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="sheet-body">
        <header className="bar"><h2>{title}</h2><button className="text" onClick={onClose}>Close</button></header>
        {children}
      </div>
    </dialog>
  )
}
