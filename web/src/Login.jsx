import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { post } from './api.js'
import { spike } from './ui.jsx'

// Where the nerve cells fire on each channel, from 0 to 100, and how strongly.
const CHANNELS = [
  ['core', [[14, 0.9], [22, 0.7], [71, 1]]],
  ['', [[48, 0.35], [83, 0.3]]],
  ['brain_data', [[34, 0.8], [58, 0.95]]],
  ['', [[9, 0.3], [66, 0.4]]],
  ['bci', [[27, 1], [44, 0.7], [90, 0.85]]],
  ['', [[19, 0.35], [76, 0.3]]],
  ['core', [[39, 0.8], [52, 1], [86, 0.7]]],
]
const Channels = () => (
  <div className="channels" aria-hidden="true">
    <svg viewBox="0 0 800 700" preserveAspectRatio="xMidYMid slice">
      {CHANNELS.map(([area, spikes], row) => {
        const base = 84 + row * 96
        let x = 0
        const line = spikes.map(([at, size]) => {
          const from = `M${x} ${base}H${at * 8 - 32}`
          x = at * 8 + 32
          return from + spike(at * 8, base, base - 72 * size, 32)
        })
        return <path key={row} className={area && `a-${area}`} d={`${line.join('')}M${x} ${base}H800`} />
      })}
    </svg>
  </div>
)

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
      <Channels />
      <div className="login">
        <h1>{setup ? 'Set up Terry' : invite ? 'Join Terry' : 'Terry'}</h1>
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
