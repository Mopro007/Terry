import { useEffect, useState } from 'react'
import { post, put, useData } from './api.js'
import { changeTheme, savedTheme, THEMES } from './theme.js'
import { attempt, Close, Dialog, Edge, Loading, PARTS, Problem, toast } from './ui.jsx'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export default function Settings({ session, onClose, onSignOut }) {
  const { data, error, reload, setData } = useData('/settings')
  const save = (change) =>
    attempt(async () => {
      setData(await put('/settings', change))
      toast('Saved')
    })
  const run = () =>
    attempt(async () => {
      await post('/runs')
      toast('Looking for new papers')
      onClose()
    })
  const signOut = () =>
    attempt(async () => {
      await post('/logout')
      onSignOut()
    })
  return (
    <Dialog id="set" label="Settings" onClose={onClose}>
      <div className="dlg">
        <div className="dh">
          <div className="row sp top-row">
            <h2>Settings</h2>
            <Close onClick={onClose} />
          </div>
          <Edge />
        </div>
        <div className="db sections">
          <Theme />
          {error && !data && <Problem error={error} onRetry={reload} />}
          {!data && !error && <Loading>Opening your settings</Loading>}
          <Keys ai={session.ai} />
          {data && <Form s={data} save={save} onRun={run} />}
          <section>
            <h3>Your data</h3>
            <div className="row">
              <a className="sec button" href="/api/export" download>
                Download everything
              </a>
              <button className="sec" onClick={signOut}>
                Sign out
              </button>
            </div>
            <p className="soft sm">
              Signed in as {session.user.email}. You can also <a href="/record-test">test recording on this phone</a>.
            </p>
          </section>
        </div>
      </div>
    </Dialog>
  )
}

function Theme() {
  const [theme, setTheme] = useState(savedTheme)
  return (
    <section>
      <h3 id="theme">Theme</h3>
      <div className="themes" role="radiogroup" aria-labelledby="theme">
        {THEMES.map(([key, name]) => (
          <label key={key}>
            <input
              type="radio" name="theme" value={key} checked={theme === key}
              onChange={(e) => {
                setTheme(key)
                changeTheme(key, e.target.parentElement)
              }}
            />
            <span className={`swatch ${key}`} aria-hidden="true">
              <i />
              <i />
            </span>
            <span className="name">{name}</span>
          </label>
        ))}
      </div>
      <p className="soft sm">System follows this device, and changes when it does. The choice is saved on this device only.</p>
    </section>
  )
}

function Keys({ ai }) {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname)
  const where = local ? 'the .env file in the terry folder, then restart Terry' : 'Render: open terry-ai, then Environment, paste it and save'
  return (
    <section>
      <h3>AI keys</h3>
      {ai.reachable ? (
        <ul className="plain keys">
          <li>
            Claude <b>{ai.claude ? 'connected' : 'no key yet'}</b>
          </li>
          <li>
            Gemini <b>{ai.gemini ? 'connected' : 'no key, optional'}</b>
          </li>
        </ul>
      ) : (
        <p>The AI service is still waking up, so Terry can’t see your keys yet.</p>
      )}
      {ai.reachable && !ai.claude && (
        <p className="box">
          Paste your Claude key as <code>ANTHROPIC_API_KEY</code> in {where}. {ai.sample && 'The sample papers then disappear and Terry starts with real ones.'}
        </p>
      )}
    </section>
  )
}

function Form({ s, save, onRun }) {
  const [weights, setWeights] = useState(s.weights)
  useEffect(() => setWeights(s.weights), [s.weights])
  const pick = (key, label, list, hint) => (
    <label className="field">
      {label}
      <select value={s[key]} onChange={(e) => save({ [key]: e.target.value })}>
        {list.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </select>
      {hint && <span className="soft sm">{hint}</span>}
    </label>
  )
  const check = (key, label) => (
    <label className="pick">
      <input type="checkbox" checked={s[key]} onChange={(e) => save({ [key]: e.target.checked })} />
      {label}
    </label>
  )
  return (
    <>
      <section>
        <h3>Weekly run</h3>
        <p>Terry looks for new papers at this time.</p>
        <div className="row">
          <select aria-label="Day" value={s.runDay} onChange={(e) => save({ runDay: Number(e.target.value) })}>
            {DAYS.map((name, i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </select>
          <input type="time" aria-label="Time" key={s.runTime} defaultValue={s.runTime} onBlur={(e) => e.target.value && e.target.value !== s.runTime && save({ runTime: e.target.value })} />
          <span className="soft">{s.timezone.split('/').at(-1).replaceAll('_', ' ')} time</span>
        </div>
        <p className="soft sm">Between 07:00 and 01:00, because the free server sleeps at night.</p>
        <div>
          <button className="sec" onClick={onRun}>
            Look for papers now
          </button>
        </div>
      </section>

      <section>
        <h3>What makes a high score</h3>
        {PARTS.map(([key, name]) => (
          <label key={key} className="field weight">
            <span>
              {name} <b>{weights[key]}</b>
            </span>
            <input
              type="range" min="0" max="60" step="5" value={weights[key]} style={{ '--v': weights[key] / 60 }}
              onChange={(e) => setWeights({ ...weights, [key]: Number(e.target.value) })}
              onPointerUp={() => save({ weights })}
              onKeyUp={() => save({ weights })}
            />
          </label>
        ))}
        <p className="soft sm">The paper list reorders when you change these. {!s.customWeights && 'Citations join by themselves after four weekly runs.'}</p>
        {s.customWeights && (
          <div>
            <button className="sec" onClick={() => save({ weights: null })}>
              Back to the standard weights
            </button>
          </div>
        )}
      </section>

      <section>
        <h3>Models</h3>
        {pick('scriptModel', 'Writes scripts', s.models)}
        {pick('reviewModel', 'Checks scripts', s.models)}
        {pick('chatModel', 'Answers in the paper chat', s.models.filter((m) => m.provider === 'claude'))}
        {pick('briefModel', 'Rates papers and writes briefs', s.briefModels)}
        {s.wins.length > 0 && (
          <p>
            <b>Your blind picks so far.</b> {s.wins.map((w) => `${w.model} won ${w.won} of ${w.of}`).join('. ')}.
          </p>
        )}
        {check('learnFromScripts', 'Learn from my last three approved scripts')}
      </section>

      <section>
        <h3>AI cost</h3>
        <p>
          <b>${s.spent.toFixed(2)}</b> this month. Terry stops using AI at your limit.
        </p>
        <Save label="Monthly limit in dollars" value={String(s.monthlyLimit)} type="number" onSave={(v) => save({ monthlyLimit: Number(v) })} />
        {check('geminiFree', 'My Gemini key is on the free tier')}
      </section>

      <section>
        <h3>Your niche</h3>
        <Save label="Search words, one per line" value={s.keywords.join('\n')} standard={s.defaults.keywords.join('\n')} rows={8} onSave={(v) => save({ keywords: v.split('\n') })} />
        <Save label="How Terry judges relevance" value={s.rubric} standard={s.defaults.rubric} rows={9} onSave={(v) => save({ rubric: v })} />
      </section>
    </>
  )
}

function Save({ label, value, standard, rows, type, onSave }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const props = { value: text, onChange: (e) => setText(e.target.value) }
  return (
    <div className="stack">
      <label className="field">
        {label}
        {rows ? <textarea rows={rows} {...props} /> : <input type={type} min="0" max="1000" {...props} />}
      </label>
      {(text !== value || (standard && standard !== value)) && (
        <div className="row">
          {text !== value && (
            <button className="pri" disabled={!text.trim()} onClick={() => onSave(text)}>
              Save
            </button>
          )}
          {standard && standard !== text && (
            <button className="sec" onClick={() => setText(standard)}>
              Use the standard text
            </button>
          )}
        </div>
      )}
    </div>
  )
}
