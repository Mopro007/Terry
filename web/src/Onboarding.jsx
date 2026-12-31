import { useState } from 'react'
import { Link } from 'react-router'
import { post, useData } from './api.js'
import { Hello } from './Login.jsx'
import { Keys } from './Settings.jsx'
import { Disclaimer, TermsText } from './Terms.jsx'
import { VERSION } from './terms.js'
import { FieldStep, VoiceStep } from './Welcome.jsx'
import { attempt, Loading, Problem, Ring } from './ui.jsx'

/** For a step that shows or changes settings. */
function withSettings(Step) {
  return function StepWithSettings({ onDone }) {
    const { data, error, reload } = useData('/settings')
    if (!data) return error ? <Problem error={error} onRetry={reload} /> : <Loading>One moment</Loading>
    return <Step settings={data} onDone={onDone} />
  }
}

/** One screen for every step in server/onboarding.js, in the same order. `onDone` asks the server for the next step. */
const SCREENS = {
  key: { hello: 'First, I need a key to think with.', Screen: KeyStep },
  field: { hello: 'Now, tell me what to read.', Screen: withSettings(FieldStep) },
  voice: { hello: 'And how do you sound?', Screen: withSettings(VoiceStep) },
  terms: { hello: 'One last page to read.', Screen: TermsStep },
}

export default function Onboarding({ session, onDone, onSignOut }) {
  const { hello, Screen } = SCREENS[session.step]
  const names = Object.keys(SCREENS)
  const signOut = () => attempt(() => post('/logout').then(onSignOut))
  return (
    <main className="entry steps" key={session.step}>
      <Hello text={hello} className="small" />
      <div className="login">
        <p className="soft sm">
          Step {names.indexOf(session.step) + 1} of {names.length}
        </p>
        <Screen onDone={onDone} />
        <p className="soft sm links">
          <span>Signed in as {session.user.email}</span>
          <Link to="/about#report">Report a problem</Link>
          <button className="txt" onClick={signOut}>
            Sign out
          </button>
        </p>
      </div>
    </main>
  )
}

function KeyStep({ onDone }) {
  const { data, error, reload, setData } = useData('/settings')
  const [busy, setBusy] = useState(false)
  if (!data) return error ? <Problem error={error} onRetry={reload} /> : <Loading>One moment</Loading>
  const ready = data.keys.some((k) => k.ending)
  return (
    <>
      <h2>Add your AI key</h2>
      <p>Terry works with your own key from Gemini, Claude or OpenAI. One is enough, and you can add the others later. Gemini has a free tier, so it is the easiest way to start.</p>
      <Keys keys={[...data.keys].sort((a, b) => (b.provider === 'gemini') - (a.provider === 'gemini'))} onDone={setData} plain />
      {ready && (
        <button
          className="pri" disabled={busy}
          onClick={async () => {
            setBusy(true)
            await onDone()
            setBusy(false)
          }}
        >
          Continue
        </button>
      )}
    </>
  )
}

function TermsStep({ onDone }) {
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const accept = async () => {
    setBusy(true)
    await attempt(async () => {
      await post('/terms', { version: VERSION })
      await onDone()
    })
    setBusy(false)
  }
  return (
    <>
      <h2>Before you start</h2>
      <Disclaimer />
      <h2>Terms of use</h2>
      <div className="terms" tabIndex={0} role="region" aria-label="Terms of use">
        <TermsText />
      </div>
      <p className="soft sm">
        <a href="/terms" target="_blank" rel="noreferrer">
          Open the terms on their own page
        </a>
      </p>
      <label className="pick">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        I have read the points above and I agree to the terms of use.
      </label>
      <button className="pri" disabled={!agreed || busy} onClick={accept}>
        {busy && <Ring />}
        Agree and open Terry
      </button>
    </>
  )
}
