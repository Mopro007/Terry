import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { post } from './api.js'
import CodeForm, { askForCode } from './CodeForm.jsx'
import { Edge, Ring, Terry, Typed } from './ui.jsx'

const HELLO = 'I read the papers. You tell the story.'
const TEXT = {
  setup: ['Set up Terry', 'Create the owner’s account. Everybody else signs up by themselves later.', 'Create account'],
  in: ['Sign in to Terry', 'New research, ready to film.', 'Sign in'],
  up: ['Create your account', 'Terry sends a code to your email to check that it is yours.', 'Send me a code'],
  forgot: ['Choose a new password', 'Terry sends a code to the email of your account.', 'Send me a code'],
}

/** The yellow side of every page before Terry opens. */
export const Hello = ({ text = HELLO, className = '' }) => (
  <div className={`hello ${className}`}>
    <div>
      <Terry />
      <h1 aria-label={text}>
        <Typed text={text} pace={45} most={2000} />
      </h1>
    </div>
    <Edge />
  </div>
)

export default function Login({ session, onDone }) {
  const { pathname } = useLocation()
  const go = useNavigate()
  const mode = session.needsSetup ? 'setup' : { '/sign-up': 'up', '/forgot-password': 'forgot' }[pathname] ?? 'in'
  // A new form for every page, so no error or code stays from the last one.
  return (
    <main className="entry">
      <Hello />
      <Form key={mode} mode={mode} session={session} onDone={onDone} onHome={() => go('/', { replace: true })} />
    </main>
  )
}

function Form({ mode, session, onDone, onHome }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState('') // the address that got a code
  const [email, setEmail] = useState('')
  const [title, about, button] = TEXT[mode]
  const byCode = mode === 'up' || mode === 'forgot'
  const purpose = mode === 'up' ? 'signup' : 'password'
  const done = async () => {
    await onDone()
    onHome()
  }

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const form = Object.fromEntries(new FormData(event.target))
      if (byCode) {
        await askForCode(purpose, email)
        setSent(email)
        setBusy(false)
        return
      }
      const { timeZone: timezone } = Intl.DateTimeFormat().resolvedOptions()
      await post(mode === 'setup' ? '/setup' : '/login', { ...form, timezone })
      await done()
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  if (sent) {
    return (
      <div className="login">
        <h2>Check your email</h2>
        <p>
          {mode === 'up' ? 'Terry sent a code to ' : 'If there is an account for '}
          <b>{sent}</b>
          {mode === 'up' ? '.' : ', a code is on its way.'}
        </p>
        <CodeForm purpose={purpose} email={sent} button={mode === 'up' ? 'Create account' : 'Save and sign in'} onDone={done} onBack={() => setSent('')} />
      </div>
    )
  }
  if (mode === 'up' && !session.signup) {
    return (
      <div className="login">
        <h2>Sign-up opens soon</h2>
        <p>Terry can’t take new people yet. Please come back in a few days.</p>
        <p>
          <Link to="/sign-in">I already have an account</Link>
        </p>
      </div>
    )
  }
  return (
    <div className="login">
      <h2>{title}</h2>
      <p>{about}</p>
      <form className="stack" onSubmit={submit}>
        {mode === 'setup' && session.needsCode && (
          <label>
            Setup code
            <input name="code" type="text" autoComplete="off" required />
            <span className="sm soft">In Render, open terry-web, then Environment, and copy SETUP_CODE.</span>
          </label>
        )}
        <label>
          Email
          <input name="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        {!byCode && (
          <label>
            Password
            <input name="password" type="password" autoComplete={mode === 'setup' ? 'new-password' : 'current-password'} minLength={mode === 'setup' ? 10 : undefined} required />
            {mode === 'setup' && <span className="sm soft">At least 10 characters.</span>}
          </label>
        )}
        {error && (
          <p className="warn" role="alert">
            {error}
          </p>
        )}
        <button className="pri" disabled={busy}>
          {busy && <Ring />}
          {busy ? 'One moment' : button}
        </button>
      </form>
      {mode === 'in' && (
        <p className="links">
          <Link to="/sign-up">Create an account</Link>
          <Link to="/forgot-password">Forgot your password?</Link>
        </p>
      )}
      {byCode && (
        <p className="links">
          <Link to="/sign-in">{mode === 'up' ? 'I already have an account' : 'Back to sign in'}</Link>
        </p>
      )}
      {mode === 'up' && (
        <p className="soft sm">
          Next you add your own AI key and agree to the <Link to="/terms">terms of use</Link>.
        </p>
      )}
    </div>
  )
}
