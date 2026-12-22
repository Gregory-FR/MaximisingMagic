import { useEffect, useRef, type ReactNode } from 'react'
import type { Commander } from '../../shared/types.ts'

/** A commander's art, or their initial when there is none. */
export function Art({ commander, className = '' }: { commander: Commander; className?: string }) {
  return (
    <span className={`art ${className}`} aria-hidden="true">
      {commander.name[0]}
      {commander.image && <img src={commander.image} alt="" draggable={false} onError={(e) => { e.currentTarget.hidden = true }} />}
    </span>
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
