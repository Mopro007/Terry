import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { patch, useData } from './api.js'
import { keepScripts } from './offline.js'
import { author, claimCount, openClaims } from './Script.jsx'
import { attempt, Band, length, Loading, Problem, Ring, spoken, STATUS, toast } from './ui.jsx'

const working = (s) => s.job && !s.job.error

export default function Scripts({ version, onOpen, onSettings }) {
  const navigate = useNavigate()
  const { data, error, reload, setData } = useData('/scripts', (list) => (list.some(working) ? 3000 : 0))
  useEffect(() => {
    if (version) reload()
  }, [version, reload])
  useEffect(() => {
    if (data) keepScripts(data)
  }, [data])

  const update = (script, change, message) =>
    attempt(async () => {
      const result = await patch(`/scripts/${script.id}`, change)
      setData((list) => list.map((s) => (s.id === script.id ? { ...s, ...result } : s)))
      toast(message)
    })
  const groups = [
    ['Being written', data?.filter((s) => s.status === 'none')],
    ...Object.entries(STATUS).map(([status, name]) => [name, data?.filter((s) => s.status === status)]),
  ].filter(([, list]) => list?.length)
  const record = (s) => navigate(`/teleprompter?script=${s.id}`)
  const open = (s) => onOpen(s.paper, 'script')

  return (
    <>
      <Band title="Scripts" sub="Everything you asked Terry to write" onSettings={onSettings} />
      <div className="wrap">
        {error && <Problem error={error} onRetry={reload} />}
        {!data && !error && <Loading>Opening your scripts</Loading>}
        {data && !groups.length && <p>No scripts yet. Open a paper and choose Write script.</p>}
        {groups.map(([name, list]) => (
          <section className="grp" key={name}>
            <h2>
              {name}
              <span className="count">{list.length}</span>
            </h2>
            {list.map((s) => (
              <div className="item" key={s.id}>
                <div>
                  <h3>{s.title}</h3>
                  {working(s) && <p className="soft working"><Ring /> Terry is working on it.</p>}
                  {s.job?.error && <p className="warn sm">{s.job.error}</p>}
                  {s.status === 'pick' && <p className="soft">The model names stay hidden until you choose.</p>}
                  {s.hook && s.status !== 'pick' && (
                    <>
                      <p>{s.hook}</p>
                      <p className="soft sm">
                        {length(spoken(s))}. {author(s)}
                      </p>
                      {s.status === 'draft' && openClaims(s) > 0 && <p className="warn sm">{claimCount(openClaims(s))} to check</p>}
                    </>
                  )}
                </div>
                <div className="row">
                  {s.status === 'none' && (
                    <button className="sec" onClick={() => open(s)}>
                      Open paper
                    </button>
                  )}
                  {s.status === 'pick' && (
                    <button className="pri" onClick={() => open(s)}>
                      Read both drafts
                    </button>
                  )}
                  {s.status === 'draft' && (
                    <button className="pri" onClick={() => open(s)}>
                      Review script
                    </button>
                  )}
                  {s.status === 'approved' && (
                    <>
                      <button className="pri" onClick={() => record(s)}>
                        Record
                      </button>
                      <button className="sec" onClick={() => open(s)}>
                        Open script
                      </button>
                    </>
                  )}
                  {s.status === 'filmed' && (
                    <>
                      <button className="pri" onClick={() => update(s, { status: 'posted' }, 'Marked as posted. Add the views later.')}>
                        Mark as posted
                      </button>
                      <button className="sec" onClick={() => open(s)}>
                        Copy the caption
                      </button>
                      <button className="sec" onClick={() => record(s)}>
                        Record again
                      </button>
                    </>
                  )}
                  {s.status === 'posted' && <Views script={s} onSave={(views) => update(s, { views }, 'Views saved')} />}
                  {['draft', 'pick', 'none'].includes(s.status) && !working(s) && (
                    <button className="txt" onClick={() => update(s, { status: 'dismissed' }, 'Script put away')}>
                      Put away
                    </button>
                  )}
                </div>
              </div>
            ))}
          </section>
        ))}
      </div>
    </>
  )
}

const Views = ({ script, onSave }) => (
  <form
    className="row"
    onSubmit={(e) => {
      e.preventDefault()
      onSave(Number(new FormData(e.target).get('views')))
    }}
  >
    <label className="row">
      Views, all platforms
      <input type="number" name="views" min="0" step="1" required inputMode="numeric" defaultValue={script.views ?? ''} />
    </label>
    <button className="sec">Save</button>
  </form>
)
