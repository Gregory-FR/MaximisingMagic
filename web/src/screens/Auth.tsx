import { useState, type FormEvent } from 'react'
import { api, type Session } from '../api.ts'
import { useAction } from '../hooks.ts'
import { ErrorText } from '../ui.tsx'

export function Auth({ invited, onSignIn }: { invited: boolean; onSignIn: (session: Session) => void }) {
  const [isNew, setIsNew] = useState(invited)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const { busy, error, run } = useAction()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => onSignIn(await (isNew ? api.signUp : api.logIn)(username, password)))
  }

  return (
    <main className="page auth">
      <img src="/icon.svg" alt="" width="96" height="96" />
      <h1>Maximising Magic</h1>
      <p>{invited ? 'You have been invited to a game. Sign in to take your seat.' : 'Track life. Settle who actually wins the most.'}</p>
      <form onSubmit={submit}>
        <label>Username
          <input id="username" value={username} onChange={(e) => setUsername(e.target.value)}
            autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={20} required />
        </label>
        <label>Password
          <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
            autoComplete={isNew ? 'new-password' : 'current-password'} minLength={isNew ? 8 : undefined} maxLength={200} required />
        </label>
        {isNew && <p className="hint">At least 8 characters. It can't be reset yet, so save it somewhere.</p>}
        <ErrorText>{error}</ErrorText>
        <button className="primary" disabled={busy}>{isNew ? 'Create account' : 'Log in'}</button>
      </form>
      <button className="text" onClick={() => setIsNew(!isNew)}>
        {isNew ? 'I already have an account' : 'Create an account'}
      </button>
    </main>
  )
}
