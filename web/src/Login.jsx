import { useState } from 'react'
import { post } from './api.js'
import { Edge, Ring, Terry, Typed } from './ui.jsx'

const HELLO = 'I read the papers. You tell the story.'

export default function Login({ session, onDone }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const setup = session.needsSetup

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      onDone(await post(setup ? '/setup' : '/login', Object.fromEntries(new FormData(event.target))))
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
        <h2>{setup ? 'Set up Terry' : 'Sign in to Terry'}</h2>
        <p>
          {setup
            ? 'Create your account. It is the only one, and nobody else can sign up after you.'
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
            <input name="password" type="password" autoComplete={setup ? 'new-password' : 'current-password'} minLength={setup ? 10 : undefined} required />
            {setup && <span className="sm soft">At least 10 characters.</span>}
          </label>
          {error && (
            <p className="warn" role="alert">
              {error}
            </p>
          )}
          <button className="pri" disabled={busy}>
            {busy && <Ring />}
            {busy ? 'One moment' : setup ? 'Create account' : 'Sign in'}
          </button>
        </form>
      </div>
    </main>
  )
}
