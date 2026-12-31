import { useState } from 'react'
import { PLACES } from './About.jsx'
import { patch, useData } from './api.js'
import { attempt, Band, day, Loading, Problem, toast } from './ui.jsx'

const STATUSES = [
  ['new', 'New'],
  ['working', 'Working on it'],
  ['fixed', 'Fixed'],
  ['closed', 'Closed'],
]
const open = (report) => ['new', 'working'].includes(report.status)
const VIEWS = [
  ['Open', open],
  ['Done', (report) => !open(report)],
]
const WHEN = { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }

/** Only the owner sees this. */
export default function Reports({ onSettings }) {
  const { data, error, reload, setData } = useData('/reports')
  const [view, setView] = useState(0)
  const update = (report, status) =>
    attempt(async () => {
      const next = await patch(`/reports/${report.id}`, { status })
      setData((list) => list.map((r) => (r.id === report.id ? next : r)))
      toast('Status saved')
    })
  const shown = data?.filter(VIEWS[view][1]) ?? []
  return (
    <>
      <Band title="Problem reports" sub="What people reported on the About page. Only you can see this." onSettings={onSettings} />
      <div className="wrap">
        {error && !data && <Problem error={error} onRetry={reload} />}
        {!data && !error && <Loading>Opening the reports</Loading>}
        {data && (
          <div className="chips run" role="group" aria-label="Which reports">
            {VIEWS.map(([name, test], i) => (
              <button key={name} aria-pressed={view === i} onClick={() => setView(i)}>
                {name} {data.filter(test).length}
              </button>
            ))}
          </div>
        )}
        {data && !shown.length && <p className="empty">{view ? 'Reports you mark as fixed or closed appear here.' : 'No open reports.'}</p>}
        {shown.map((r) => (
          <article className="item" key={r.id}>
            <div>
              <h3>{PLACES.find(([key]) => key === r.place)?.[1] ?? 'Somewhere else'}</h3>
              <p className="said">{r.text}</p>
              <p className="soft sm">
                {day(r.createdAt, WHEN)}, from {r.email ? <a href={`mailto:${r.email}`}>{r.email}</a> : 'a deleted account'}
              </p>
              <details className="sm">
                <summary>{r.device || 'Device not known'}</summary>
                <p className="soft">{r.browser}</p>
              </details>
            </div>
            <label className="field sm">
              Status
              <select value={r.status} onChange={(e) => update(r, e.target.value)}>
                {STATUSES.map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </article>
        ))}
      </div>
    </>
  )
}
