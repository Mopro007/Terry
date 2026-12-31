import { useEffect, useMemo, useState } from 'react'
import { get } from '../api.js'
import { Icon } from '../ui.jsx'
import { toEdited } from './cuts.js'
import { mentions, openPage, paperScenes, shotAt } from './paper.js'
import { clock } from './player.js'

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
  if (state === 'none') return <p>Terry can show the paper when your video reads one of your scripts. This video matches none of them.</p>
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
        <button className="sec wide" onClick={retry}>
          Try again
        </button>
      </>
    )
  }
  const list = shots.map((shot, i) => ({ ...shot, i, from: toEdited(shot.at, keep) })).sort((a, b) => a.from - b.from)
  const hide = (index) => setShots(shots.map((s, i) => (i === index ? { ...s, off: !s.off } : s)))
  return (
    <>
      <p>{list.length ? 'When you mention the paper, its page appears with the title and the abstract in yellow.' : 'Terry did not hear you mention the paper. Go to a moment in the video and add it there.'}</p>
      {list.length > 0 && (
        <ul className="plain scenes">
          {list.map(({ i, at, from, off }) => (
            <li key={at} className={off ? 'off' : ''}>
              <button onClick={() => onShow(from)}>
                <Icon name="play" />
                <span>The paper at {clock(from)}</span>
              </button>
              <input type="checkbox" role="switch" className="switch" checked={!off} aria-label={`Show the paper at ${clock(from)}`} onChange={() => hide(i)} />
            </li>
          ))}
        </ul>
      )}
      <button className="sec wide" onClick={() => setShots([...shots, shotAt(time(), keep)])}>
        Add the paper here
      </button>
      {!page.real && <p className="sm soft">Terry found no free PDF of this paper, so it shows the title and the abstract on a plain page.</p>}
    </>
  )
}
