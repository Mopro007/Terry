import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { patch, post, useData } from './api.js'
import { AREAS, attempt, Band, Close, day, Dialog, Loading, PARTS, PartsBar, Problem, Rate, STATUS, toast } from './ui.jsx'

const MAX_COMPARE = 3

export default function Papers({ version, onOpen, onSettings }) {
  const [week, setWeek] = useState('')
  const [area, setArea] = useState('all')
  const [sort, setSort] = useState('score')
  const [selected, setSelected] = useState([])
  const [side, setSide] = useState(false)
  const runs = useData('/runs', (list) => (list[0]?.status === 'running' ? 3000 : 0))
  const { data, error, reload, setData } = useData(`/papers${week ? `?run=${week}` : ''}`)

  const latest = runs.data?.[0]
  const previous = useRef()
  useEffect(() => {
    // Show the new list as soon as the run ends.
    if (previous.current === 'running' && latest?.status !== 'running') {
      setWeek('')
      reload()
    }
    previous.current = latest?.status
  }, [latest?.status, reload])
  useEffect(() => {
    if (version) reload()
  }, [version, reload])

  const start = () =>
    attempt(async () => {
      await post('/runs')
      runs.reload()
    })

  const all = data?.papers ?? []
  const list = all.filter((p) => area === 'all' || p.area === area)
  if (sort === 'mine') list.sort((a, b) => b.rating - a.rating || b.total - a.total)
  const done = runs.data?.filter((r) => r.status === 'done') ?? []
  const change = (id, update) => setData((d) => ({ ...d, papers: d.papers.map((p) => (p.id === id ? { ...p, ...update } : p)) }))
  const rate = (paper, rating) => {
    change(paper.id, { rating })
    patch(`/papers/${paper.id}`, { rating }).catch((e) => {
      change(paper.id, { rating: paper.rating })
      toast(e.message)
    })
  }
  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id].slice(-MAX_COMPARE)))

  return (
    <>
      <Band
        title="Top papers"
        sub={data?.run ? `${all.length} ${all.length === 1 ? 'paper' : 'papers'} from the run on ${day(data.run.startedAt, { weekday: 'long', day: 'numeric', month: 'long' })}` : 'New research, ranked for your videos'}
        onSettings={onSettings}
      >
        {all.length ? <Trace papers={all} onOpen={onOpen} /> : undefined}
      </Band>
      <div className="wrap">
        <RunState loaded={Boolean(runs.data)} run={latest} onStart={start} />
        {error && <Problem error={error} onRetry={reload} />}
        {!data && !error && <Loading />}
        {data?.run && (
          <div className="stack">
            <div className="chips" role="group" aria-label="Part of the niche">
              {[['all', 'All'], ...Object.entries(AREAS)].map(([key, name]) => (
                <button key={key} aria-pressed={area === key} onClick={() => setArea(key)}>
                  {name}
                </button>
              ))}
            </div>
            <div className="row">
              <select aria-label="Week" value={week} onChange={(e) => setWeek(e.target.value)}>
                {done.map((r, i) => (
                  <option key={r.id} value={i ? r.id : ''}>
                    {i ? day(r.startedAt) : 'Latest run'}
                  </option>
                ))}
              </select>
              <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="score">Highest score</option>
                <option value="mine">My rating</option>
              </select>
            </div>
          </div>
        )}
        {list.map((p) => (
          <article className="paper" key={p.id}>
            <div className="num">{p.total}</div>
            <div className="body">
              <h3>
                <button onClick={() => onOpen(p.id)}>{p.title}</button>
              </h3>
              <PartsBar parts={p.parts} weights={data.weights} />
              <p>{p.brief}</p>
              <p className="soft sm">
                {p.rising && <b className="rising">Rising again. </b>}
                {[AREAS[p.area], ...p.tags].filter(Boolean).join(', ')}. Preprint.
              </p>
              <div className="row sp">
                <Rate value={p.rating} onRate={(n) => rate(p, n)} />
                <label className="pick">
                  <input type="checkbox" checked={selected.includes(p.id)} onChange={() => toggle(p.id)} />
                  Compare
                </label>
              </div>
              <div className="row">
                <button className="pri" onClick={() => onOpen(p.id)}>
                  Open paper
                </button>
                {p.script === 'writing' && <span className="sm soft">Script: being written</span>}
                {STATUS[p.script] && <span className="sm soft">Script: {STATUS[p.script].toLowerCase()}</span>}
              </div>
            </div>
          </article>
        ))}
        {data?.run && !list.length && (
          <p className="empty">
            {all.length ? 'No papers in this part of the niche. Choose All to see the full list.' : 'This run found no new papers in your niche.'}
          </p>
        )}
        {list.length > 0 && (
          <p className="soft sm key">
            {PARTS.filter(([key]) => data.weights[key] > 0).map(([key, name]) => (
              <span key={key}>
                <i className={`p-${key}`} /> {name}
              </span>
            ))}
          </p>
        )}
      </div>
      {selected.length > 0 && (
        <div id="sel">
          <span>
            {selected.length} selected{selected.length < 2 ? ', pick one more' : ''}
          </span>
          <span>
            <button onClick={() => setSelected([])}>Clear</button>
            <button className="pri" disabled={selected.length < 2} onClick={() => setSide(true)}>
              Compare
            </button>
          </span>
        </div>
      )}
      {side && (
        <SideBySide
          papers={selected.map((id) => all.find((p) => p.id === id)).filter(Boolean)}
          weights={data.weights}
          onClose={() => setSide(false)}
          onOpen={(id) => {
            setSide(false)
            onOpen(id)
          }}
        />
      )}
    </>
  )
}

function RunState({ loaded, run, onStart }) {
  if (!loaded) return null
  if (!run) {
    return (
      <div className="box run stack">
        <p>Terry has not looked for papers yet.</p>
        <div>
          <button className="pri" onClick={onStart}>
            Look for papers now
          </button>
        </div>
      </div>
    )
  }
  if (run.status === 'running') {
    return (
      <div className="box run" role="status">
        <h3>Looking for new papers</h3>
        <p>{run.progress}.</p>
        {run.error && <p className="sm soft">Trying again: {run.error}</p>}
      </div>
    )
  }
  if (run.status === 'failed') {
    return (
      <div className="box run stack" role="alert">
        <div>
          <h3>The last run stopped</h3>
          <p>{run.error}</p>
        </div>
        <div>
          <button className="pri" onClick={onStart}>
            Run again
          </button>
        </div>
      </div>
    )
  }
  return null
}

/** The scores drawn as nerve spikes: the taller the spike, the higher the score. */
function Trace({ papers, onOpen }) {
  const ref = useRef()
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize(entry.contentRect))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  const base = height - 26
  const step = width / papers.length
  const y = (score) => base - (Math.max(0, score - 40) / 60) * (base - 26)
  let line = `M0 ${base}`
  papers.forEach((p, i) => {
    const x = step * (i + 0.5)
    const u = Math.min(step / 2, 44)
    line += `L${x - u * 0.72} ${base}q${u * 0.16} -9 ${u * 0.32} 0L${x - u * 0.2} ${base + 5}L${x} ${y(p.total)}L${x + u * 0.2} ${base + 16}L${x + u * 0.36} ${base}q${u * 0.2} -14 ${u * 0.36} 0`
  })
  return (
    <svg id="trace" ref={ref} viewBox={`0 0 ${width || 1} ${height || 1}`} role="group" aria-label="Papers by virality score">
      {width > 0 && (
        <>
          <path d={`${line}L${width} ${base}`} fill="none" stroke="var(--blue)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
          {papers.map((p, i) => (
            <g
              key={p.id}
              className="hit"
              role="button"
              tabIndex="0"
              aria-label={`Score ${p.total}: ${p.title}`}
              onClick={() => onOpen(p.id)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return
                e.preventDefault()
                onOpen(p.id)
              }}
            >
              <title>{p.title}</title>
              <rect x={step * i} y="0" width={step} height={height} fill="transparent" />
              <text x={step * (i + 0.5)} y={y(p.total) - 8}>
                {p.total}
              </text>
            </g>
          ))}
        </>
      )}
    </svg>
  )
}

function SideBySide({ papers, weights, onClose, onOpen }) {
  const rows = [
    ['Score', (p) => <b className="num big">{p.total}</b>],
    ...PARTS.filter(([key]) => weights[key] > 0).map(([key, name]) => [name, (p) => p.parts[key] ?? 'No data yet']),
    ['My rating', (p) => p.rating || 'Not rated'],
    ['Brief', (p) => p.brief],
    ['Why', (p) => p.appealReason],
    [
      '',
      (p) => (
        <button className="pri" onClick={() => onOpen(p.id)}>
          Open
        </button>
      ),
    ],
  ]
  return (
    <Dialog id="cmp" label="Compare papers" onClose={onClose}>
      <div className="dlg">
        <div className="dh">
          <div className="row sp top-row">
            <h2>Side by side</h2>
            <Close onClick={onClose} />
          </div>
        </div>
        <div className="db scroll-x">
          <table style={{ minWidth: papers.length > 2 ? papers.length * 190 + 80 : 0 }}>
            <thead>
              <tr>
                <td />
                {papers.map((p) => (
                  <th key={p.id}>{p.title}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([name, cell]) => (
                <tr key={name}>
                  <th scope="row" className="sm">
                    {name}
                  </th>
                  {papers.map((p) => (
                    <td key={p.id}>{cell(p)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Dialog>
  )
}
