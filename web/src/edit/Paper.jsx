import { useEffect, useMemo, useState } from 'react'
import { get } from '../api.js'
import { toEdited } from './cuts.js'
import { mentions, openPage, paperScenes, shotAt } from './paper.js'

const clock = (s) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`

/** The page of the paper and the moments it shows. `script`: the id of the script this video reads, if Terry knows it. */
export function usePaper({ captions, keep, script }) {
  const [page, setPage] = useState({ state: 'none' }) // none, loading, ready, failed
  const [changed, setChanged] = useState(null) // the moments, once the person changed them
  const [tries, setTries] = useState(0)

  useEffect(() => {
    setChanged(null)
    if (!script) return setPage({ state: 'none' })
    let open = true
    setPage({ state: 'loading' })
    get(`/scripts/${script}/page`)
      .then(async (paper) => ({ state: 'ready', name: paper.title, page: await openPage(paper) }))
      .catch((error) => ({ state: 'failed', error: error.message }))
      .then((next) => open && setPage(next))
    return () => (open = false)
  }, [script, tries])

  const found = useMemo(() => mentions(captions.flatMap((c) => c.words), page.name).map((at) => ({ at })), [captions, page.name])
  const shots = changed ?? found
  const scenes = useMemo(() => paperScenes(shots, keep, page.page), [shots, keep, page.page])
  return { ...page, shots, scenes, setShots: setChanged, retry: () => setTries((n) => n + 1) }
}

/** `time()`: where the preview is now, on the clock of the edited video. `onShow(time)`: go there. */
export default function Paper({ paper, keep, time, onShow }) {
  const { state, error, page, shots, setShots, retry } = paper
  if (state === 'none') return <p className="sm">Terry shows the paper when the video reads one of your scripts. This video matches none of them.</p>
  if (state === 'loading') {
    return (
      <>
        <p role="status">Getting a picture of the paper</p>
        <progress aria-label="Getting a picture of the paper" />
      </>
    )
  }
  if (state === 'failed') {
    return (
      <>
        <p role="alert">{error}</p>
        <div>
          <button className="sec" onClick={retry}>
            Try again
          </button>
        </div>
      </>
    )
  }
  const list = shots.map((shot, i) => ({ ...shot, i, from: toEdited(shot.at, keep) })).sort((a, b) => a.from - b.from)
  const hide = (index) => setShots(shots.map((s, i) => (i === index ? { ...s, off: !s.off } : s)))
  return (
    <>
      <p className="sm">
        {list.length ? 'The paper appears here, with its title and abstract marked in yellow.' : 'You don’t mention the paper in this video. Go to a moment and add it there.'}
        {!page.real && ' There is no free PDF of this paper, so Terry shows its title and abstract on a plain page.'}
      </p>
      {list.map(({ i, from, off }) => (
        <div className="row sp nowrap scene" key={shots[i].at}>
          <button className="txt" onClick={() => onShow(from)}>
            At {clock(from)}
          </button>
          <button className="sec" aria-pressed={!off} aria-label={`${off ? 'Show' : 'Hide'} the paper at ${clock(from)}`} onClick={() => hide(i)}>
            {off ? 'Show' : 'Hide'}
          </button>
        </div>
      ))}
      <div>
        <button className="sec" onClick={() => setShots([...shots, shotAt(time(), keep)])}>
          Add the paper here
        </button>
      </div>
    </>
  )
}
