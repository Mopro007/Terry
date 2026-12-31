import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { del, post, put, useData } from './api.js'
import { changeTheme, savedTheme, THEMES } from './theme.js'
import { attempt, Close, copy, Dialog, Edge, Loading, PARTS, Problem, Ring, toast } from './ui.jsx'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export default function Settings({ session, onClose, onKeys, onSignOut }) {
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
          {data && (
            <Keys
              keys={data.keys}
              onDone={(next) => {
                setData(next)
                onKeys()
              }}
            />
          )}
          {data && <Form s={data} save={save} onRun={run} />}
          {session.user.owner && <Invite />}
          <Help owner={session.user.owner} />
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

const KEY_HELP = {
  claude: ['Writes scripts, answers in the paper chat and plans animations. Every use is billed to your Anthropic account.', 'https://platform.claude.com/settings/keys'],
  gemini: ['Optional. Rates papers for free on its free tier, and can do all the other work too.', 'https://aistudio.google.com/apikey'],
  openai: ['Optional. Can do all the work too. Every use is billed to your OpenAI account, which needs prepaid credit first.', 'https://platform.openai.com/api-keys'],
}

function Keys({ keys, onDone }) {
  return (
    <section>
      <h3>Your AI keys</h3>
      <p>Terry uses your keys only for your papers, scripts and chats. They are stored encrypted, and the app never shows them again.</p>
      {keys.map((k) => (
        <Key key={k.provider} {...k} onDone={onDone} />
      ))}
    </section>
  )
}

function Key({ provider, name, ending, shared, onDone }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [help, link] = KEY_HELP[provider]
  const act = async (work, message) => {
    setBusy(true)
    await attempt(async () => {
      onDone(await work())
      setText('')
      toast(message)
    })
    setBusy(false)
  }
  const save = (event) => {
    event.preventDefault()
    act(() => put(`/keys/${provider}`, { key: text }), `${name} key saved`)
  }
  return (
    <form className="stack" onSubmit={save}>
      <label className="field">
        <span>
          {name} <b>{ending ? `connected, ends in ${ending}` : shared ? 'connected on the server' : 'no key yet'}</b>
        </span>
        <input
          type="password" autoComplete="off" spellCheck={false} value={text} disabled={busy}
          placeholder={ending ? 'Paste a new key to replace it' : 'Paste your key'} onChange={(e) => setText(e.target.value)}
        />
        <span className="soft sm">
          {help}{' '}
          <a href={link} target="_blank" rel="noreferrer">
            Get a key
          </a>
        </span>
      </label>
      {(text.trim() || ending) && (
        <div className="row">
          {text.trim() && (
            <button className="pri" disabled={busy}>
              {busy && <Ring />}
              {busy ? 'Checking the key' : 'Save key'}
            </button>
          )}
          {ending && (
            <button type="button" className="sec" disabled={busy} onClick={() => act(() => del(`/keys/${provider}`), `${name} key removed`)}>
              Remove
            </button>
          )}
        </div>
      )}
      {busy && <p className="soft sm" role="status">This can take a minute if Terry’s AI service was asleep.</p>}
    </form>
  )
}

function Help({ owner }) {
  return (
    <section>
      <h3>Help and problems</h3>
      <p>How to use Terry, who made it, and where to report something that doesn’t work.</p>
      <div className="row">
        <Link className="sec button" to="/about">
          About Terry
        </Link>
        <Link className="sec button" to="/about#report">
          Report a problem
        </Link>
        {owner && (
          <Link className="sec button" to="/reports">
            Read the reports
          </Link>
        )}
      </div>
    </section>
  )
}

/** Only the owner sees this. */
function Invite() {
  const { data, setData } = useData('/invite')
  if (!data) return null
  const link = data.code && `${location.origin}/?invite=${data.code}`
  const change = (work) => attempt(async () => setData(await work()))
  return (
    <section>
      <h3>Invite people</h3>
      <p>
        Everyone gets a separate account and pays for AI with their own key. {data.people === 1 ? 'One person has joined.' : data.people > 1 && `${data.people} people have joined.`}
      </p>
      {link && (
        <label className="field">
          Invite link
          <input type="text" readOnly value={link} onFocus={(e) => e.target.select()} />
          <span className="soft sm">Anyone with this link can create an account. Turning it off keeps the accounts that exist.</span>
        </label>
      )}
      <div className="row">
        {link ? (
          <>
            <button className="pri" onClick={() => copy(link)}>
              Copy link
            </button>
            <button className="sec" onClick={() => change(() => del('/invite'))}>
              Turn off
            </button>
          </>
        ) : (
          <button className="sec" onClick={() => change(() => post('/invite'))}>
            Create an invite link
          </button>
        )}
      </div>
    </section>
  )
}

function Form({ s, save, onRun }) {
  const [weights, setWeights] = useState(s.weights)
  useEffect(() => setWeights(s.weights), [s.weights])
  const noKey = new Map(s.keys.filter((k) => !k.ending && !k.shared).map((k) => [k.provider, k.name]))
  const pick = (key, label, list, hint) => (
    <label className="field">
      {label}
      <select value={s[key]} onChange={(e) => save({ [key]: e.target.value })}>
        {list.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
            {noKey.has(m.provider) && ` (needs your ${noKey.get(m.provider)} key)`}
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
        {pick('chatModel', 'Answers in the paper chat', s.models)}
        {pick('animationModel', 'Plans the animations in videos', s.models)}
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
