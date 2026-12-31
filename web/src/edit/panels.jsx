/** What each tool of the video editor shows when it is open. */
import { useEffect, useRef } from 'react'
import { Icon, Ring } from '../ui.jsx'
import { rewrite, textOf } from './captions.js'
import { drawBack, drawScene, STYLES } from './draw.js'
import { LAYOUTS } from './compose.js'
import { clock } from './player.js'
import { TRANSITIONS } from './scenes.js'

/** Choices side by side, each with a small drawing of what it does. */
export const Tiles = ({ name, value, list, onPick, className = '' }) => (
  <div className={`tiles ${className}`} role="group" aria-label={name}>
    {list.map(([key, label, drawing]) => (
      <button key={key} aria-pressed={key === value} onClick={() => onPick(key)}>
        {drawing}
        <span>{label}</span>
      </button>
    ))}
  </div>
)

// Two words and the quiet between them.
const Quiet = ({ dots }) => (
  <span className="quiet" aria-hidden="true">
    {[9, 20, 13].map((h) => <i key={h} style={{ height: h }} />)}
    {Array.from({ length: dots }, (_, i) => <i key={i} className="dot-gap" />)}
    {[16, 22, 10].map((h) => <i key={h} style={{ height: h }} />)}
  </span>
)
const PACE_LIST = [['off', 'Off', <Quiet key="q" dots={6} />], ['gentle', 'Gentle', <Quiet key="q" dots={3} />], ['normal', 'Normal', <Quiet key="q" dots={1} />], ['tight', 'Tight', <Quiet key="q" dots={0} />]]

export function Silences({ pace, onPick, before, after }) {
  const cut = before - after
  return (
    <>
      <div className="lengths">
        {cut < 0.1 ? (
          <>
            <b className="num">{clock(after)}</b>
            <p>{pace === 'off' ? 'Silences stay in the video.' : 'There is no silence to cut.'}</p>
          </>
        ) : (
          <>
            <s className="num">{clock(before)}</s>
            <b className="num" key={after}>{clock(after)}</b>
            <p>{cut.toFixed(1)} seconds of silence cut</p>
          </>
        )}
      </div>
      <Tiles name="Cut silences" value={pace} onPick={onPick} list={PACE_LIST} />
    </>
  )
}

const Phone = ({ kind }) => (
  <span className={`mini ${kind}`} aria-hidden="true">
    <i />
  </span>
)
const PLACES = [['off', 'Off', <Phone key="p" kind="none" />], ['lower', 'Lower', <Phone key="p" kind="lower" />], ['middle', 'Middle', <Phone key="p" kind="middle" />]]

export function Captions({ place, onPick, onFix, deaf, onRetry }) {
  if (deaf) return <Deaf why={deaf} onRetry={onRetry} />
  return (
    <>
      <Tiles name="Captions" value={place} onPick={onPick} list={PLACES} />
      {place !== 'off' && (
        <button className="sec wide" onClick={onFix}>
          Fix words
        </button>
      )}
    </>
  )
}

export const Deaf = ({ why, onRetry }) => (
  <>
    <p>{why}</p>
    <button className="sec wide" onClick={onRetry}>
      Try captions again
    </button>
  </>
)

export const Words = ({ captions, setCaptions, onShow }) => (
  <>
    <p className="sm soft">Empty a line to hide that caption.</p>
    <div className="words">
      {captions.map((caption, i) => (
        <label key={caption.start}>
          <span className="num sm soft">{clock(caption.start)}</span>
          <input
            type="text" aria-label={`Caption ${i + 1}`} defaultValue={textOf(caption)} onFocus={() => onShow(caption)}
            onBlur={(e) => e.target.value !== textOf(caption) && setCaptions((list) => list.map((c, n) => (n === i ? rewrite(c, e.target.value) : c)))}
          />
        </label>
      ))}
    </div>
  </>
)

const LAYOUT_LIST = Object.entries(LAYOUTS).map(([key, name]) => [key, name, <Phone key="p" kind={key} />])

/** Choose a style, let the AI plan the scenes, and leave out the ones that do not help. */
export function Animations({ plan, options, onChange, onGenerate, onHide, onShow, known }) {
  const working = plan.state === 'working'
  const { scenes } = plan
  return (
    <>
      <div className="looks" role="group" aria-label="Animation style">
        {Object.entries(STYLES).map(([key, { name }]) => (
          <button key={key} aria-pressed={key === options.style} onClick={() => onChange({ style: key })}>
            <Sample style={key} />
            <span>{name}</span>
          </button>
        ))}
      </div>
      <Tiles name="Place" value={options.layout} onPick={(layout) => onChange({ layout })} list={LAYOUT_LIST} />
      {plan.error && <p role="alert">{plan.error}</p>}
      <button className={`${scenes.length ? 'sec' : 'pri'} wide`} disabled={working} onClick={onGenerate}>
        {working && <Ring />}
        {working ? 'Planning your animations' : scenes.length ? 'Generate again' : 'Generate animations'}
      </button>
      {working && <p className="sm soft" role="status">This can take a minute. You can keep editing.</p>}
      {scenes.length > 0 && (
        <ul className="plain scenes">
          {scenes.map((scene, i) => (
            <li key={scene.start} className={scene.off ? 'off' : ''}>
              <button onClick={() => onShow(scene)}>
                <Icon name="play" />
                <span>{scene.title || 'Scene'}</span>
              </button>
              <input type="checkbox" role="switch" className="switch" checked={!scene.off} aria-label={`Show ${scene.title || 'this scene'}`} onChange={() => onHide(i)} />
              {scene.check?.length > 0 && !scene.off && <p className="sm">Check this number: {scene.check.join(', ')}. It is not in the paper or in your words.</p>}
            </li>
          ))}
        </ul>
      )}
      {plan.sample && <p className="sm soft">These are sample scenes. With an AI key, Terry plans scenes for your video.</p>}
      <p className="sm soft">
        {scenes.length > 0
          ? 'You can change the style and the place without generating again.'
          : `The AI reads ${known ? 'the paper and ' : ''}the words of your video. ${known ? '' : 'They match none of your scripts, so no paper is used. '}The video itself stays on this device.`}
      </p>
    </>
  )
}

const DEMO = {
  kind: 'cycle', title: '', shapes: [],
  items: [['brain', 0], ['spark', 0.35], ['chip', 0.7]].map(([icon, at]) => ({ icon, at, label: '', detail: '', value: null, unit: '' })),
}
/** A small moving example of a style. */
function Sample({ style }) {
  const canvas = useRef()
  useEffect(() => {
    const { current: sheet } = canvas
    const pen = sheet.getContext('2d')
    const area = { x: 0, y: 0, w: sheet.width, h: sheet.height }
    const draw = (time) => {
      drawBack(pen, style, area)
      drawScene(pen, style, DEMO, time, area)
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return draw(3)
    let frame = requestAnimationFrame(function step(now) {
      draw((now / 1000) % 6)
      frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [style])
  return <canvas ref={canvas} width="208" height="144" aria-hidden="true" />
}

const Join = ({ kind }) => (
  <span className={`join ${kind}`} aria-hidden="true">
    <i />
    <i />
  </span>
)
const JOINS = [['off', 'Off', <Join key="j" kind="off" />], ...Object.entries(TRANSITIONS).map(([key, name]) => [key, name, <Join key="j" kind={key} />])]

export const Transitions = ({ join, onPick, cuts, count }) => (
  <>
    <Tiles name="Transitions between cuts" className="three" value={join} onPick={onPick} list={JOINS} />
    <p className="sm soft">
      {!cuts ? 'This video has no cuts yet. Transitions appear where a silence is cut out.' : count ? `Added to ${count === 1 ? '1 cut' : `${count} cuts`}. Play the video to see them.` : 'The parts follow each other directly.'}
    </p>
  </>
)
