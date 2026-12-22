import { useEffect, useState, type FormEvent } from 'react'
import type { Commander, Deck } from '../../../shared/types.ts'
import { api } from '../api.ts'
import { useAction } from '../hooks.ts'
import { searchCommanders } from '../scryfall.ts'
import { Art, ErrorText, Sheet } from '../ui.tsx'

export function DeckForm({ onClose, onAdded }: { onClose: () => void; onAdded: (deck: Deck) => void }) {
  const [commander, setCommander] = useState<Commander | null>(null)
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [results, setResults] = useState<Commander[]>([])
  const [status, setStatus] = useState<'idle' | 'searching' | 'done' | 'failed'>('idle')
  const { busy, error, run } = useAction()

  useEffect(() => {
    setResults([])
    if (text.trim().length < 2) { setStatus('idle'); return }
    setStatus('searching')
    const abort = new AbortController()
    const timer = setTimeout(() => {
      searchCommanders(text, abort.signal).then(
        (found) => { setResults(found); setStatus('done') },
        () => { if (!abort.signal.aborted) setStatus('failed') },
      )
    }, 400)
    return () => { clearTimeout(timer); abort.abort() }
  }, [text])

  const save = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => onAdded(await api.addDeck({ name, commander: commander! })))
  }

  if (commander) {
    return (
      <Sheet title="Name your deck" onClose={onClose}>
        <Art commander={commander} className="preview" />
        <p>{commander.name}</p>
        <form onSubmit={save}>
          <label>Deck name (optional)
            <input id="deck-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={commander.name} maxLength={60} />
          </label>
          <ErrorText>{error}</ErrorText>
          <button className="primary" disabled={busy}>Save deck</button>
          <button type="button" className="text" onClick={() => setCommander(null)}>Choose another commander</button>
        </form>
      </Sheet>
    )
  }
  return (
    <Sheet title="Choose a commander" onClose={onClose}>
      <label>Commander name
        <input id="commander" type="search" autoFocus value={text} onChange={(e) => setText(e.target.value)}
          autoCorrect="off" spellCheck={false} maxLength={150} placeholder="Start typing…" />
      </label>
      <p className="hint" role="status">
        {status === 'searching' && 'Searching…'}
        {status === 'failed' && "Card search isn't available right now."}
        {status === 'done' && !results.length && 'No commanders match that.'}
      </p>
      <ul className="results">
        {results.map((c) => (
          <li key={c.name}><button className="row" onClick={() => setCommander(c)}><Art commander={c} /><span>{c.name}</span></button></li>
        ))}
      </ul>
      {(status === 'failed' || status === 'done') && (
        <button className="text" onClick={() => setCommander({ name: text.trim(), image: null, artist: null })}>
          Use “{text.trim()}” without art
        </button>
      )}
    </Sheet>
  )
}
