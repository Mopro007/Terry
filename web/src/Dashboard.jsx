import { useState } from 'react'
import { Link } from 'react-router'
import { del, put, useData, post } from './api.js'
import CodeForm, { askForCode } from './CodeForm.jsx'
import { attempt, Band, day, Loading, Problem, Ring, toast } from './ui.jsx'

const BILLING = {
  claude: 'https://platform.claude.com/settings/billing',
  gemini: 'https://aistudio.google.com/usage',
  openai: 'https://platform.openai.com/settings/organization/billing/overview',
}
const LONG = { day: 'numeric', month: 'long', year: 'numeric' }
const money = (n) => (n > 0 && n < 0.01 ? 'under $0.01' : `$${n.toFixed(2)}`)
const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`

export default function Dashboard({ onSettings, onSignOut }) {
  const { data, error, reload, setData } = useData('/account')
  return (
    <>
      <Band title="Dashboard" sub="Your account and what you used" onSettings={onSettings} />
      <div className="wrap reading">
        {error && !data && <Problem error={error} onRetry={reload} />}
        {!data && !error && <Loading>Counting</Loading>}
        {data && (
          <>
            <Account a={data} />
            <Usage a={data} />
            <Credits a={data} onChange={setData} onSettings={onSettings} />
            <Password email={data.email} />
            <Data a={data} onSignOut={onSignOut} />
          </>
        )}
      </div>
    </>
  )
}

const Facts = ({ rows }) => (
  <dl className="facts">
    {rows.map(([name, value]) => (
      <div key={name}>
        <dt>{name}</dt>
        <dd>{value}</dd>
      </div>
    ))}
  </dl>
)

const Account = ({ a }) => {
  const connected = a.providers.filter((p) => p.ending).map((p) => p.name)
  return (
    <section>
      <h2>Account</h2>
      <Facts
        rows={[
          ['Email', a.email],
          ['Status', a.owner ? 'Active, owner of Terry' : 'Active, beta member'],
          ['Member since', day(a.since, LONG)],
          ['AI keys', connected.join(', ') || (a.owner ? 'On the server' : 'None')],
          ...(a.terms ? [['Terms', <>Agreed on {day(a.terms.at, LONG)}, <Link to="/terms">read them</Link></>]] : [['Terms', <Link to="/terms">Read them</Link>]]),
        ]}
      />
    </section>
  )
}

function Usage({ a }) {
  const { counts: c, spent, jobs } = a
  return (
    <section>
      <h2>How you used Terry</h2>
      <Facts
        rows={[
          ['Paper searches', c.runs.toLocaleString('en')],
          ['Papers rated for you', c.papers.toLocaleString('en')],
          ['Scripts written', c.scripts.toLocaleString('en')],
          ['Videos filmed or posted', c.filmed.toLocaleString('en')],
          ['Questions in the paper chat', c.questions.toLocaleString('en')],
        ]}
      />
      <h3>AI cost</h3>
      <p>
        <b>{money(spent.month)}</b> of your ${spent.limit} limit this month, and {money(spent.total)} since you joined.
      </p>
      <Meter part={spent.limit ? spent.month / spent.limit : 1} label="Part of the monthly limit that is used" />
      {jobs.length > 0 && <Facts rows={jobs.map((j) => [j.name, `${money(j.spent)}, ${count(j.requests, 'request')}`])} />}
    </section>
  )
}

const Meter = ({ part, label }) => {
  const percent = Math.round(Math.min(1, Math.max(0, part)) * 100)
  return (
    <div className="meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <i style={{ width: `${percent}%` }} />
    </div>
  )
}

function Credits({ a, onChange, onSettings }) {
  return (
    <section>
      <h2>Credit with your AI providers</h2>
      <p>
        Providers don’t tell apps your balance. Type in what your account shows today, and Terry counts down from it. This is an estimate: it only knows what Terry itself used.
      </p>
      {a.providers.map((p) => (
        <Credit key={p.provider} p={p} onChange={onChange} onSettings={onSettings} />
      ))}
    </section>
  )
}

function Credit({ p, onChange, onSettings }) {
  const [text, setText] = useState('')
  const save = (amount) =>
    attempt(async () => {
      onChange(await put(`/account/credit/${p.provider}`, { amount }))
      setText('')
      toast('Saved')
    })
  const { credit } = p
  return (
    <div className="stack credit">
      <h3>{p.name}</h3>
      <p>
        {money(p.spent)} spent in {count(p.requests, 'request')}.{' '}
        <a href={BILLING[p.provider]} target="_blank" rel="noreferrer">
          See the real balance
        </a>
      </p>
      {p.free ? (
        <p className="soft sm">
          Set to the free tier, so Terry counts no cost.{' '}
          <button className="txt inline" onClick={onSettings}>
            Change this in Settings
          </button>
        </p>
      ) : (
        <>
          {credit && (
            <>
              <p>
                About <b>{money(credit.left)}</b> left of the ${credit.amount} you had on {day(credit.at, LONG)}.
                {credit.left <= credit.amount * 0.1 && ' Time to top it up.'}
              </p>
              <Meter part={credit.amount ? credit.left / credit.amount : 0} label={`Estimated ${p.name} credit left`} />
            </>
          )}
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault()
              save(Number(text))
            }}
          >
            <input type="number" inputMode="decimal" min="0" max="100000" step="0.01" required aria-label={`${p.name} credit today, in dollars`} placeholder="Credit today in $" value={text} onChange={(e) => setText(e.target.value)} />
            <button className="sec">Save</button>
            {credit && (
              <button type="button" className="txt" onClick={() => save(null)}>
                Stop counting
              </button>
            )}
          </form>
        </>
      )}
    </div>
  )
}

function Password({ email }) {
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const start = async () => {
    setBusy(true)
    await attempt(async () => {
      await askForCode('password', email)
      setSent(true)
    })
    setBusy(false)
  }
  return (
    <section>
      <h2>Password</h2>
      {sent ? (
        <>
          <p>
            Terry sent a code to <b>{email}</b>.
          </p>
          <CodeForm
            purpose="password" email={email} button="Change password" onBack={() => setSent(false)}
            onDone={() => {
              setSent(false)
              toast('Password changed. Your other devices are signed out.')
            }}
          />
        </>
      ) : (
        <>
          <p>Terry emails you a code, and you choose a new password with it. All your other devices are signed out.</p>
          <div>
            <button className="sec" disabled={busy} onClick={start}>
              {busy && <Ring />}
              Change my password
            </button>
          </div>
        </>
      )}
    </section>
  )
}

function Data({ a, onSignOut }) {
  const [sure, setSure] = useState(false)
  const signOut = () => attempt(() => post('/logout').then(onSignOut))
  const remove = (event) => {
    event.preventDefault()
    const { password } = Object.fromEntries(new FormData(event.target))
    attempt(async () => {
      await del('/account', { password })
      onSignOut()
      toast('Your account is deleted')
    })
  }
  return (
    <section>
      <h2>Your data</h2>
      <div className="row">
        <a className="sec button" href="/api/export" download>
          Download everything
        </a>
        <button className="sec" onClick={signOut}>
          Sign out
        </button>
        {!a.owner && !sure && (
          <button className="txt" onClick={() => setSure(true)}>
            Delete my account
          </button>
        )}
      </div>
      {sure && (
        <form className="box stack" onSubmit={remove}>
          <p>
            <b>This can’t be undone.</b> Your papers, scripts, chats, settings and AI keys are deleted. Videos you saved to your phone stay there.
          </p>
          <label className="field">
            Your password
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          <div className="row">
            <button className="pri">Delete my account</button>
            <button type="button" className="sec" onClick={() => setSure(false)}>
              Keep it
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
