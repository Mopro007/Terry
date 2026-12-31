import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { patch, useData } from './api.js'
import { draft, dropDraft } from './edit/draft.js'
import { keepScripts } from './offline.js'
import Stage from './Stage.jsx'
import { attempt, Band, length, Loading, Problem, spoken, toast } from './ui.jsx'

const Editor = lazy(() => import('./Editor.jsx'))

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
  const [left, setLeft] = useState(null) // a take from last time that was not saved
  const [video, setVideo] = useState(null)
  useEffect(() => {
    if (!current && !video) draft().then(setLeft)
  }, [current, video])
  const texts = ready?.map((s) => ({ id: s.id, text: spoken(s) })) ?? []
  return (
    <>
      <Band title="Teleprompter" sub="Pick a script and it opens over your camera" onSettings={onSettings} />
      <div className="wrap">
        {error && !scripts && <Problem error={error} onRetry={reload} />}
        {!scripts && !error && <Loading>Opening your scripts</Loading>}
        {left && !current && (
          <div className="box stack left-take">
            <p>A video from last time is not saved yet: {left.title}</p>
            <div className="row">
              <button className="pri" onClick={() => setVideo({ ...left, scripts: [{ id: left.script, text: left.text }], left: true })}>
                Open it
              </button>
              <button className="txt" onClick={() => dropDraft().then(() => setLeft(null))}>
                Delete it
              </button>
            </div>
          </div>
        )}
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
        {scripts && (
          <div className="stack edit-saved">
            <h3>Edit a video you already have</h3>
            <p className="soft sm">Terry cuts the silences and adds captions, animations and transitions. The video stays on this device and is not uploaded.</p>
            <div>
              <label className="sec button">
                Choose a video
                <input
                  type="file" accept="video/*" className="sr"
                  onChange={(e) => {
                    const [file] = e.target.files
                    e.target.value = ''
                    if (file) setVideo({ file, title: file.name.replace(/\.\w+$/, ''), scripts: texts })
                  }}
                />
              </label>
            </div>
          </div>
        )}
      </div>
      {video && (
        <Suspense fallback={<div className="wait over"><Loading>Opening the editor</Loading></div>}>
          <Editor {...video} animate={!offline} onSaved={() => video.left && dropDraft()} onClose={() => setVideo(null)} />
        </Suspense>
      )}
      {current && (
        <Stage
          title={current.title}
          text={spoken(current)}
          script={offline ? undefined : current.id}
          onFilmed={onFilmed && (() => onFilmed(current))}
          onClose={() => setParams({}, { replace: true })}
        />
      )}
    </>
  )
}
