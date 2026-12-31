import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { post } from './api.js'
import { Edge, Ring, Terry, Typed } from './ui.jsx'

const HELLO = 'I read the papers. You tell the story.'

export default function Login({ session, onDone }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [params, setParams] = useSearchParams()
  const invite = params.get('invite')
  const setup = session.needsSetup
  const create = setup || Boolean(invite)

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const form = Object.fromEntries(new FormData(event.target))
      const { timeZone: timezone } = Intl.DateTimeFormat().resolvedOptions()
      if (setup) await post('/setup', { ...form, timezone })
      else if (invite) await post('/signup', { ...form, timezone, invite })
      else await post('/login', form)
      setParams({}, { replace: true })
      await onDone()
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  return (
    <main className="entry">
      <div className="hello">
        <div>
          <Terry />
          <h1 aria-label={HELLO}>
            <Typed text={HELLO} pace={45} most={2000} />
          </h1>
        </div>
        <Edge />
      </div>
      <div className="login">
        <h2>{setup ? 'Set up Terry' : invite ? 'Join Terry' : 'Sign in to Terry'}</h2>
        <p>
          {setup
            ? 'Create your account. You can invite other people later.'
            : invite
              ? 'You are invited. Your account has its own papers, scripts and settings.'
              : 'New research where AI meets neuroscience, ready to film.'}
        </p>
        <form className="stack" onSubmit={submit}>
          {session.needsCode && (
            <label>
              Setup code
              <input name="code" type="text" autoComplete="off" required />
              <span className="sm soft">In Render, open terry-web, then Environment, and copy SETUP_CODE.</span>
            </label>
          )}
          <label>
            Email
            <input name="email" type="email" autoComplete="username" required />
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete={create ? 'new-password' : 'current-password'} minLength={create ? 10 : undefined} required />
            {create && <span className="sm soft">At least 10 characters.</span>}
          </label>
          {error && (
            <p className="warn" role="alert">
              {error}
            </p>
          )}
          <button className="pri" disabled={busy}>
            {busy && <Ring />}
            {busy ? 'One moment' : create ? 'Create account' : 'Sign in'}
          </button>
          {invite && !setup && (
            <button type="button" className="sec" onClick={() => setParams({}, { replace: true })}>
              I already have an account
            </button>
          )}
        </form>
      </div>
    </main>
  )
}
