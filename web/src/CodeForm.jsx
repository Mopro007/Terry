import { useState } from 'react'
import { post } from './api.js'
import { attempt, Ring, toast } from './ui.jsx'

const SEND = { signup: '/signup/code', password: '/password/code' }
export const askForCode = (purpose, email) => post(SEND[purpose], { email })

/** The code from the email and a new password. For a new account and for a changed password. */
export default function CodeForm({ purpose, email, button, onDone, onBack }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const { code, password } = Object.fromEntries(new FormData(event.target))
      const { timeZone: timezone } = Intl.DateTimeFormat().resolvedOptions()
      await post(purpose === 'signup' ? '/signup' : '/password', { email, code, password, timezone })
      await onDone()
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }
  const again = () =>
    attempt(async () => {
      await askForCode(purpose, email)
      toast('A new code is on its way')
    })
  return (
    <form className="stack" onSubmit={submit}>
      {/* For password managers. */}
      <input className="away" type="email" name="email" value={email} readOnly autoComplete="username" tabIndex={-1} aria-hidden="true" />
      <label className="field">
        Code from the email
        <input name="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,8}" title="Six digits" required autoFocus />
        <span className="sm soft">It has six digits and works for 15 minutes. Check your spam folder too.</span>
      </label>
      <label className="field">
        {purpose === 'signup' ? 'Choose a password' : 'New password'}
        <input name="password" type="password" autoComplete="new-password" minLength={10} maxLength={200} required />
        <span className="sm soft">At least 10 characters.</span>
      </label>
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
      <button className="pri" disabled={busy}>
        {busy && <Ring />}
        {busy ? 'One moment' : button}
      </button>
      <div className="row">
        <button type="button" className="txt" onClick={again}>
          Send a new code
        </button>
        <button type="button" className="txt" onClick={onBack}>
          Back
        </button>
      </div>
    </form>
  )
}
