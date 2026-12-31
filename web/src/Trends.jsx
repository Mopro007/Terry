import { useData } from './api.js'
import { Band, day, Loading, Problem } from './ui.jsx'

const capital = (s) => s[0].toUpperCase() + s.slice(1)

export default function Trends({ onSettings }) {
  const { data, error, reload } = useData('/trends?weeks=8')
  const topics = data?.topics.slice(0, 12) ?? []
  const enough = data?.runs >= 4
  const title = enough && topics[0]?.change > 0 ? `${capital(topics[0].name)}: rising fastest` : 'Trends'
  const max = Math.max(...topics.flatMap((t) => t.counts), 1)
  const [lead, rest] = enough ? [topics[0], topics.slice(1)] : [null, topics]
  return (
    <>
      <Band title={title} sub="Papers in your field each week, before Terry picks the top ones" onSettings={onSettings} />
      <div className="wrap">
        {error && <Problem error={error} onRetry={reload} />}
        {!data && !error && <Loading>Counting the papers</Loading>}
        {data && !enough && (
          <p className="box run">
            Trends need about four weekly runs. You have {data.runs} so far.
          </p>
        )}
        {lead && <Topic {...lead} max={max} enough className="top-topic" from={data.from} />}
        {rest.length > 0 && (
          <section className="topics">
            <p className="soft sm since">Papers a week since {day(data.from)}</p>
            {rest.map((topic) => (
              <Topic key={topic.name} {...topic} max={max} enough={enough} className="topic" />
            ))}
          </section>
        )}
        {data && <Videos {...data} />}
      </div>
    </>
  )
}

function Topic({ name, counts, change, max, enough, className, from }) {
  const state = enough && <span className={`sm ${change > 0 ? 'rising' : 'soft'}`}>{change > 0 ? 'Rising' : change < 0 ? 'Falling' : 'Steady'}</span>
  const bars = (
    <div className="cols" role="img" aria-label={`${name}, papers a week: ${counts.join(', ')}`}>
      {counts.map((n, i) => (
        <i key={i} style={{ '--i': i, height: `${(n / max) * 100}%` }} title={`${n} papers`} />
      ))}
    </div>
  )
  const now = (
    <span className="soft sm">
      <b>{counts.at(-1)}</b> this week
    </span>
  )
  if (!from) {
    return (
      <div className={className}>
        <h3>{capital(name)}</h3>
        {bars}
        {now}
        {state}
      </div>
    )
  }
  return (
    <div className={className}>
      <div className="row sp">
        <h3>{capital(name)}</h3>
        {state}
      </div>
      {bars}
      <div className="row sp soft sm">
        <span>{day(from, { day: 'numeric', month: 'short' })}</span>
        {now}
      </div>
    </div>
  )
}

/** Does Terry's score predict views? Only worth asking once there are enough videos. */
function Videos({ videos, videosNeeded }) {
  if (videos.length < videosNeeded) {
    return (
      <section className="videos stack">
        <h2>Does the score predict your views?</h2>
        <p>
          Terry can tell after {videosNeeded} posted videos with a view count. You have {videos.length}. Add views in Scripts, under Posted.
        </p>
      </section>
    )
  }
  const [W, H, L, B] = [640, 300, 56, 34]
  const top = Math.max(...videos.map((v) => v.views), 10)
  const x = (score) => L + (score / 100) * (W - L - 12)
  const y = (views) => H - B - (Math.log1p(views) / Math.log1p(top)) * (H - B - 16)
  return (
    <section className="videos stack">
      <h2>Score and views of your {videos.length} videos</h2>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Each dot is a video: its score from left to right, and its views from bottom to top">
        {[25, 50, 75, 100].map((s) => (
          <path key={s} d={`M${x(s)} 8V${H - B}`} />
        ))}
        <path className="axis" d={`M${L} 8V${H - B}H${W - 12}`} />
        {[0, 25, 50, 75, 100].map((s) => (
          <text key={s} x={x(s)} y={H - 12} textAnchor="middle">
            {s}
          </text>
        ))}
        {[0, top].map((v) => (
          <text key={v} x={L - 8} y={y(v) + 5} textAnchor="end">
            {new Intl.NumberFormat('en', { notation: 'compact' }).format(v)}
          </text>
        ))}
        {videos.map((v, i) => (
          <circle key={i} cx={x(v.total)} cy={y(v.views)} r="7">
            <title>{`${v.title}: score ${v.total}, ${v.views} views`}</title>
          </circle>
        ))}
      </svg>
      <p className="soft sm">Score from left to right, views from bottom to top. If the dots climb to the right, the score works for you. If not, change the weights in Settings.</p>
    </section>
  )
}
