import { useState } from 'react'
import { Link } from 'react-router'
import { put, useData } from './api.js'
import { attempt, Band, day, Loading, Problem, toast } from './ui.jsx'

const STATUS = { active: 'Active', quiet: 'Quiet', setup: 'Setting up', suspended: 'Suspended' }
const STEP = { key: 'AI key', field: 'their field', voice: 'their voice', terms: 'the terms' }
const FILTERS = [['all', 'Everyone'], ...Object.entries(STATUS)]
const DAY = 86_400_000
const number = (n) => new Intl.NumberFormat('en').format(n)
const dollars = (n) => (n > 0 && n < 0.01 ? 'under $0.01' : `$${n.toFixed(2)}`)
const many = (n, one, more = `${one}s`) => `${number(n)} ${n === 1 ? one : more}`

function ago(date) {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / DAY)
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : days < 14 ? `${days} days ago` : day(date, { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Only the owner can open this. It counts what people do and never shows what they made. */
export default function Admin({ onSettings }) {
  const { data, error, reload, setData } = useData('/admin')
  return (
    <>
      <Band title="Admin" sub="Who uses Terry and how much. Only you can open this page." onSettings={onSettings} />
      <div className="wrap admin">
        {error && !data && <Problem error={error} onRetry={reload} />}
        {!data && !error && <Loading>Counting everyone</Loading>}
        {data && (
          <>
            <Totals {...data} />
            <section className="stack">
              <h2>Problem reports</h2>
              <p>{data.newReports ? `${many(data.newReports, 'new report')} to read.` : 'No new reports.'}</p>
              <div>
                <Link className="sec button" to="/reports">
                  Read the reports
                </Link>
              </div>
            </section>
            <Weeks {...data} />
            <People people={data.people} period={data.period} onData={setData} />
            <Work {...data} />
          </>
        )}
      </div>
    </>
  )
}

function Totals({ totals, runs }) {
  const tiles = [
    ['Accounts', totals.people, totals.suspended ? `${totals.suspended} suspended` : 'none suspended'],
    ['Active this week', totals.week, `${totals.today} in the last 24 hours`],
    ['With an AI key', totals.withKey, `${totals.people - totals.withKey} without one`],
    ['Failed searches', runs.failed, `of ${many(runs.all, 'paper search', 'paper searches')} this week`],
  ]
  return (
    <dl className="tiles">
      {tiles.map(([name, value, more]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd className="big">{number(value)}</dd>
          <dd className="soft sm">{more}</dd>
        </div>
      ))}
    </dl>
  )
}

function Weeks({ from, joined, requests }) {
  const start = (i) => day(new Date(from).getTime() + i * 7 * DAY, { day: 'numeric', month: 'short' })
  return (
    <section className="stack">
      <h2>The last {joined.length} weeks</h2>
      <div className="weeks">
        <Columns title="New accounts" counts={joined} start={start} />
        <Columns title="AI requests" counts={requests} start={start} />
      </div>
      <details>
        <summary>Show the numbers</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Week from</th>
              <th scope="col">New accounts</th>
              <th scope="col">AI requests</th>
            </tr>
          </thead>
          <tbody>
            {joined.map((n, i) => (
              <tr key={i}>
                <th scope="row">{start(i)}</th>
                <td>{number(n)}</td>
                <td>{number(requests[i])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  )
}

function Columns({ title, counts, start }) {
  const max = Math.max(...counts, 1)
  return (
    <div>
      <div className="row sp">
        <h3>{title}</h3>
        <span className="soft sm">
          <b>{number(counts.at(-1))}</b> this week
        </span>
      </div>
      <div className="cols" role="img" aria-label={`${title} each week: ${counts.join(', ')}`}>
        {counts.map((n, i) => (
          <i key={i} style={{ '--i': i, height: `${(n / max) * 100}%` }} title={`Week from ${start(i)}: ${number(n)}`} />
        ))}
      </div>
      <div className="row sp soft sm">
        <span>{start(0)}</span>
        <span>now</span>
      </div>
    </div>
  )
}

function People({ people, period, onData }) {
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const matches = people.filter((p) => p.email.includes(search.trim().toLowerCase()))
  const shown = matches.filter((p) => filter === 'all' || p.status === filter)
  return (
    <section className="stack">
      <h2>
        People<span className="count">{people.length}</span>
      </h2>
      <p className="soft sm">Active means they opened Terry in the last 7 days. Setting up means they haven’t finished signing up, or they removed their last AI key. AI requests and cost are from the last {period} days, and the rest is since they joined.</p>
      <input type="search" aria-label="Search by email" placeholder="Search by email" value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="chips" role="group" aria-label="Status">
        {FILTERS.map(([key, name]) => (
          <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
            {name} {key === 'all' ? matches.length : matches.filter((p) => p.status === key).length}
          </button>
        ))}
      </div>
      <div>
        {shown.map((p) => (
          <Person key={p.id} {...p} onData={onData} />
        ))}
        {!shown.length && <p className="empty">Nobody here.</p>}
      </div>
    </section>
  )
}

function Person({ id, email, owner, joinedAt, seenAt, status, step, keys, searches, scripts, questions, requests, cost, onData }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const change = async (suspended) => {
    setBusy(true)
    await attempt(async () => {
      onData(await put(`/admin/people/${id}/suspended`, { suspended }))
      toast(suspended ? 'Account suspended' : 'Account restored')
      setAsking(false)
    })
    setBusy(false)
  }
  const facts = [
    ['Paper searches', number(searches)], ['Scripts', number(scripts)], ['Chat questions', number(questions)], ['AI requests', number(requests)], ['AI cost', dollars(cost)],
  ]
  return (
    <div className="person">
      <div className="who">
        <h3>{email}</h3>
        <p className="sm">
          <b className={status === 'active' ? 'on' : ''}>{STATUS[status]}</b> {owner && 'You, the owner. '}
          <span className="soft">
            {seenAt ? `Last here ${ago(seenAt)}.` : 'Last visit unknown.'} Joined {ago(joinedAt)}. {status === 'setup' && `Next step: ${STEP[step] ?? step}. `}
            {keys.length ? `Keys: ${keys.join(', ')}.` : 'No key connected.'}
          </span>
        </p>
      </div>
      <dl className="parts">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {!owner && !asking && (
        <button className="sec" disabled={busy} onClick={() => (status === 'suspended' ? change(false) : setAsking(true))}>
          {status === 'suspended' ? 'Restore' : 'Suspend'}
        </button>
      )}
      {asking && (
        <div className="box stack ask" role="group" aria-label={`Suspend ${email}`}>
          <p>They will be signed out and can’t use Terry until you restore the account. Nothing of theirs is deleted.</p>
          <div className="row">
            <button className="pri" autoFocus disabled={busy} onClick={() => change(true)}>
              Suspend account
            </button>
            <button className="sec" disabled={busy} onClick={() => setAsking(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function Work({ work, models, period }) {
  return (
    <section className="stack">
      <h2>What the AI does</h2>
      <p className="soft sm">Everyone together, in the last {period} days. The cost is an estimate, and each person pays for their own.</p>
      {work.length ? (
        <div className="weeks">
          <Lines title="Kind of work" lines={work} />
          <Lines title="Model" lines={models} />
        </div>
      ) : (
        <p className="empty">No AI requests yet.</p>
      )}
    </section>
  )
}

const Lines = ({ title, lines }) => (
  <table>
    <thead>
      <tr>
        <th scope="col">{title}</th>
        <th scope="col">Requests</th>
        <th scope="col">Cost</th>
      </tr>
    </thead>
    <tbody>
      {lines.map((l) => (
        <tr key={l.name}>
          <th scope="row">{l.name}</th>
          <td>{number(l.requests)}</td>
          <td>{dollars(l.cost)}</td>
        </tr>
      ))}
    </tbody>
  </table>
)
