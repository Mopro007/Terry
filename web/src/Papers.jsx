import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { patch, post, useData } from './api.js'
import { leave } from './motion.js'
import { attempt, Band, Close, day, Dialog, Dot, Loading, PARTS, Parts, Problem, Rate, spike, STATUS, Terry, toast, Typed } from './ui.jsx'

const MAX_COMPARE = 3

export default function Papers({ version, onOpen, onSettings }) {
  const [week, setWeek] = useState('')
  const [wanted, setArea] = useState('all')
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
  // The parts of the field, as these papers name them. An older run can be from another field.
  const parts = [...new Map(all.filter((p) => p.part).map((p) => [p.part.name, p.part])).values()].sort((a, b) => a.shape - b.shape)
  const area = parts.some((p) => p.name === wanted) ? wanted : 'all'
  const list = all.filter((p) => area === 'all' || p.part?.name === area)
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
        {all.length ? <Trace papers={all} area={area} onOpen={onOpen} /> : undefined}
      </Band>
      <div className="wrap">
        <RunState loaded={Boolean(runs.data)} run={latest} onStart={start} />
        {error && <Problem error={error} onRetry={reload} />}
        {!data && !error && <Loading>Opening your papers</Loading>}
        {data?.run && (
          <div className="filters">
            <div className="chips" role="group" aria-label="Part of the field">
              <button aria-pressed={area === 'all'} onClick={() => setArea('all')}>
                All
              </button>
              {parts.map((part) => (
                <button key={part.name} aria-pressed={area === part.name} onClick={() => setArea(part.name)}>
                  <Dot part={part} />
                  {part.name}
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
            <h3>
              <button onClick={() => onOpen(p.id)}>{p.title}</button>
            </h3>
            <Parts parts={p.parts} weights={data.weights} />
            <div className="body">
              <p>{p.brief}</p>
              <p className="tags">
                <Dot part={p.part} />
                {p.rising && <b className="rising">Rising again. </b>}
                {[p.part?.name, ...p.tags].filter(Boolean).join(', ')}. Preprint.
              </p>
            </div>
            <div className="acts">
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
                {p.script === 'writing' && <span className="state">Script: being written</span>}
                {STATUS[p.script] && <span className="state">Script: {STATUS[p.script].toLowerCase()}</span>}
              </div>
            </div>
          </article>
        ))}
        {data?.run && !list.length && (
          <p className="empty">
            This run found no new papers in your field.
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
          onClose={() => leave(() => setSide(false))}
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
      <div className="box run row nowrap" role="status">
        <Terry busy />
        <div>
          <h3>Looking for new papers</h3>
          <p className="soft">{run.progress && <Typed text={run.progress} />}</p>
          {run.error && <p className="sm soft">Trying again: {run.error}</p>}
        </div>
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

/** The scores drawn as nerve spikes: the taller the spike, the higher the score. How it is drawn shows the part of the field. */
function Trace({ papers, area, onOpen }) {
  const ref = useRef()
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize(entry.contentRect))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  const left = 32
  const base = height - 28
  const step = (width - left) / papers.length
  const y = (score) => base - (Math.max(0, score - 40) / 60) * (base - 12)
  return (
    <div className="scope">
      <p>Virality score</p>
      <svg id="trace" ref={ref} viewBox={`0 0 ${width || 1} ${height || 1}`} role="group" aria-label="Papers by virality score">
        {width > 0 && (
          <>
            {[100, 80, 60, 40].map((score) => (
              <g key={score}>
                <path className={score === 40 ? 'base' : 'grid'} d={`M${left} ${y(score)}H${width}`} />
                <text className="axis" x="4" y={y(score) + 4}>
                  {score}
                </text>
              </g>
            ))}
            {papers.map((p, i) => {
              const x = left + step * (i + 0.5)
              return (
                <g
                  key={p.id}
                  className={`hit part-${p.part?.shape} ${area === 'all' || p.part?.name === area ? '' : 'dim'}`}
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
                  <rect x={left + step * i} y="0" width={step} height={height} />
                  <path className="spike" style={{ '--i': i }} d={spike(x, base, y(p.total), Math.min(step / 2, 56))} />
                  <text className="value" x={x} y={y(p.total) - 8}>
                    {p.total}
                  </text>
                </g>
              )
            })}
          </>
        )}
      </svg>
    </div>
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
