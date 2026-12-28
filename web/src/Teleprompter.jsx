import { useEffect } from 'react'
import { Link, useSearchParams } from 'react-router'
import { patch, useData } from './api.js'
import { keepScripts } from './offline.js'
import Stage from './Stage.jsx'
import { attempt, Band, length, Loading, Problem, spoken, toast } from './ui.jsx'

export default function Teleprompter(props) {
  return props.offline ? <List {...props} scripts={props.offline} /> : <Online {...props} />
}

function Online(props) {
  const { data, error, reload, setData } = useData('/scripts')
  useEffect(() => {
    if (data) keepScripts(data)
  }, [data])
  const filmed = (script) =>
    attempt(async () => {
      await patch(`/scripts/${script.id}`, { status: 'filmed' })
      setData((list) => list.map((s) => (s.id === script.id ? { ...s, status: 'filmed' } : s)))
      toast('Marked as filmed')
    })
  return <List {...props} scripts={data} error={error} reload={reload} onFilmed={filmed} />
}

function List({ scripts, error, reload, onSettings, onFilmed, offline }) {
  const [params, setParams] = useSearchParams()
  const ready = scripts?.filter((s) => ['approved', 'filmed'].includes(s.status)).sort((a, b) => a.status.localeCompare(b.status))
  const current = scripts?.find((s) => s.id === params.get('script') && s.hook)
  return (
    <>
      <Band title="Teleprompter" sub="Pick a script and it opens over your camera" onSettings={onSettings} />
      <div className="wrap">
        {error && !scripts && <Problem error={error} onRetry={reload} />}
        {!scripts && !error && <Loading />}
        {ready?.length > 0 && (
          <div className="cues">
            {ready.map((s) => (
              <article className="cue" key={s.id}>
                <p className="plate">{s.hook}</p>
                <div className="stack">
                  <h3>{s.title}</h3>
                  <p className="soft sm">
                    {length(spoken(s))}
                    {s.status === 'filmed' && ', already filmed'}
                  </p>
                </div>
                <div>
                  <button className={s.status === 'filmed' ? 'sec' : 'pri'} onClick={() => setParams({ script: s.id })}>
                    Record this script
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
        {ready && !ready.length && (
          <div className="stack">
            <p>{offline ? 'No approved scripts are saved on this device.' : 'No approved scripts yet. Approve one in Scripts and it appears here.'}</p>
            {!offline && (
              <div>
                <Link className="pri button" to="/scripts">
                  Go to Scripts
                </Link>
              </div>
            )}
          </div>
        )}
      </div>
      {current && (
        <Stage
          title={current.title}
          text={spoken(current)}
          onFilmed={onFilmed && (() => onFilmed(current))}
          onClose={() => setParams({}, { replace: true })}
        />
      )}
    </>
  )
}
