import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { dropDraft, keepDraft } from './edit/draft.js'
import { cameraProblem, isSideways, keepAwake, openCamera, record, redraw, saveVideo, stopStream, toFile, videoSize } from './recorder.js'
import { Close, Dialog, Icon, Ring, seconds, toast, words } from './ui.jsx'

const Editor = lazy(() => import('./Editor.jsx'))
const KEY = 'terry:teleprompter'
const FONTS = [['Times New Roman', 'Times New Roman'], ['Georgia', 'Georgia'], ['Arial', 'Arial']]
const LOOK = { font: 'Times New Roman', align: 'left', marker: true, caps: false, bold: true, mirror: false, wpm: 150, shape: 'vertical', repair: 'auto' }
const PRESETS = {
  phone: { size: 30, lines: 4, width: 78, position: 'top', gap: 1.35, shade: 55 },
  laptop: { size: 40, lines: 5, width: 94, position: 'top', gap: 1.4, shade: 65 },
}
const TOP = { top: 'calc(env(safe-area-inset-top) + 62px)', middle: '34%', bottom: '48%' }
const MAX_TAKES = 3
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

function load() {
  const start = { ...LOOK, ...PRESETS[matchMedia('(pointer: coarse)').matches ? 'phone' : 'laptop'] }
  try {
    const look = { ...start, ...JSON.parse(localStorage.getItem(KEY)) }
    // The two fonts of the first version are gone.
    return FONTS.some(([font]) => font === look.font) ? look : { ...look, font: LOOK.font }
  } catch {
    return start
  }
}

function useLook() {
  const [look, setLook] = useState(load)
  const change = useCallback((update) => {
    setLook((old) => {
      const next = { ...old, ...update }
      try {
        localStorage.setItem(KEY, JSON.stringify(next))
      } catch {
        /* the change still works until the page closes */
      }
      return next
    })
  }, [])
  return [look, change]
}

/** The camera and the recording. */
function useCamera(look, onStopped) {
  const video = useRef()
  const stream = useRef()
  const sideways = useRef(Promise.resolve(false))
  const active = useRef(null)
  const opening = useRef(0)
  const [state, setState] = useState({ status: 'starting' })

  const close = useCallback(() => {
    opening.current++
    stopStream(stream.current)
    stream.current = null
  }, [])
  const open = useCallback(async () => {
    close()
    const turn = opening.current
    setState({ status: 'starting' })
    try {
      const next = await openCamera()
      // The person may have closed the teleprompter while the browser asked for permission.
      if (turn !== opening.current) return stopStream(next)
      stream.current = next
      const element = video.current
      element.srcObject = next
      await element.play().catch(() => {})
      if (!element.videoWidth) await new Promise((resolve) => element.addEventListener('loadedmetadata', resolve, { once: true }))
      if (turn !== opening.current) return
      sideways.current = isSideways(next, { width: element.videoWidth, height: element.videoHeight }).catch(() => false)
      next.getTracks().forEach((track) => track.addEventListener('ended', () => active.current && onStopped.current('The camera stopped, but your video up to here is safe.')))
      setState({ status: 'on' })
    } catch (error) {
      if (turn === opening.current) setState({ status: 'off', problem: cameraProblem(error) })
    }
  }, [close, onStopped])

  useEffect(() => {
    open()
    return close
  }, [open, close])

  const start = async () => {
    const element = video.current
    const turned = look.repair === 'auto' ? await sideways.current : look.repair === 'on'
    if (!stream.current) return false
    const crop = look.shape === 'vertical' && element.videoWidth > element.videoHeight
    const drawing = turned || crop ? redraw(element, stream.current, look.shape === 'vertical') : null
    active.current = { ...record(drawing?.stream ?? stream.current), drawing, camera: `${element.videoWidth} × ${element.videoHeight}`, redrawn: turned }
    return true
  }
  const stop = async () => {
    const job = active.current
    active.current = null
    if (!job) return null
    try {
      return { blob: await job.stop(), camera: job.camera, redrawn: job.redrawn }
    } finally {
      job.drawing?.stop()
    }
  }
  return { video, ...state, open, close, start, stop }
}

/** Move the text with the clock, not with the frame rate, so the speed is right on every phone. */
function useScroll(text, look) {
  const roll = useRef()
  const box = useRef()
  const at = useRef({ y: 0, max: 1, last: 0, top: 0 })
  const [moving, setMoving] = useState(false)
  const [left, setLeft] = useState(0)
  const duration = (words(text) / look.wpm) * 60
  const line = look.size * look.gap
  const height = line * look.lines + 12

  const put = useCallback(() => {
    const { y, max, top } = at.current
    if (roll.current) roll.current.style.transform = `${look.mirror ? 'scaleX(-1) ' : ''}translateY(${top - y}px)`
    setLeft(Math.max(0, Math.round(duration * (1 - y / max))))
  }, [duration, look.mirror])

  useLayoutEffect(() => {
    const measure = () => {
      if (!roll.current) return
      const share = at.current.y / at.current.max
      at.current.top = Math.min(line, height / 3)
      at.current.max = Math.max(1, roll.current.offsetHeight - line)
      at.current.y = share * at.current.max // stay at the same words when the size changes
      put()
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(roll.current)
    return () => observer.disconnect()
  }, [look, line, height, put])

  useEffect(() => {
    if (!moving) return
    at.current.last = performance.now()
    let frame = requestAnimationFrame(function step(now) {
      const a = at.current
      a.y = Math.min(a.max, a.y + (Math.min(0.1, (now - a.last) / 1000) * a.max) / duration)
      a.last = now
      put()
      if (a.y >= a.max) setMoving(false)
      else frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [moving, duration, put])

  const jump = (y) => {
    at.current.y = y
    put()
  }
  const back = () => {
    const origin = roll.current.getBoundingClientRect().top
    const starts = [...roll.current.querySelectorAll('span')].map((s) => s.getClientRects()[0].top - origin)
    jump(Math.max(0, starts.filter((y) => y < at.current.y - look.size * 0.8).at(-1) ?? 0))
  }
  return { roll, box, line, height, left, moving, setMoving, back, restart: () => jump(0), atEnd: () => at.current.y >= at.current.max }
}

export default function Stage({ title, text, script, onClose, onFilmed, onTake }) {
  const [look, change] = useLook()
  const stopped = useRef()
  const camera = useCamera(look, stopped)
  const scroll = useScroll(text, look)
  const [phase, setPhase] = useState('ready') // ready, countdown, rolling, saving, review
  const [count, setCount] = useState(3)
  const [options, setOptions] = useState(false)
  const [takes, setTakes] = useState([])
  const [shown, setShown] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const [recording, setRecording] = useState(false)
  const [editing, setEditing] = useState(false)
  const timer = useRef()

  useEffect(() => keepAwake(), [])
  useEffect(() => () => clearInterval(timer.current), [])

  const sentences = useMemo(() => text.split(/(?<=[.?!]["”]?)\s+/).reduce((list, s) => {
    // Keep the paragraph breaks, which the split removes.
    const from = list.length ? list.at(-1).end : 0
    const start = text.indexOf(s, from)
    return [...list, { text: s, end: start + s.length, gap: text.slice(start + s.length).match(/^\s*/)[0] }]
  }, []), [text])

  const finish = async (message) => {
    clearInterval(timer.current)
    scroll.setMoving(false)
    setOptions(false)
    if (!recording) {
      setPhase('ready')
      scroll.restart()
      return
    }
    setRecording(false)
    setPhase('saving')
    try {
      const take = await camera.stop()
      const file = toFile(take.blob, title)
      keepDraft({ file, title, text, script })
      const url = URL.createObjectURL(file)
      setTakes((list) => {
        const next = [...list, { file, url, saved: false }]
        next.slice(0, -MAX_TAKES).forEach((t) => URL.revokeObjectURL(t.url))
        const kept = next.slice(-MAX_TAKES)
        setShown(kept.length - 1)
        return kept
      })
      // With the camera off, the sound of the video is not quiet on an iPhone.
      camera.close()
      setPhase('review')
      if (message) toast(message)
      const size = await videoSize(take.blob)
      onTake?.({
        camera: take.camera, redrawn: take.redrawn, video: size ? `${size.width} × ${size.height}` : 'unknown size',
        format: file.type, megabytes: (file.size / 1e6).toFixed(1),
      })
    } catch (error) {
      setPhase('ready')
      toast(`The video was not saved. ${error.message}`)
    }
  }
  stopped.current = finish

  useEffect(() => {
    // iOS stops the camera when you leave the page, so end the take cleanly.
    const hidden = () => document.visibilityState === 'hidden' && recording && stopped.current('You left the page, so the recording stopped there.')
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [recording])

  const begin = () => {
    setOptions(false)
    scroll.setMoving(false)
    scroll.restart()
    setPhase('countdown')
    let n = 3
    setCount(n)
    timer.current = setInterval(async () => {
      n -= 1
      setCount(n)
      if (n > 0) return
      clearInterval(timer.current)
      try {
        setRecording(camera.status === 'on' && (await camera.start()))
      } catch {
        toast('Recording did not start, so this is only a practice round.')
      }
      setPhase('rolling')
      scroll.setMoving(true)
    }, 800)
  }
  const cancel = () => {
    clearInterval(timer.current)
    setPhase('ready')
  }
  const again = () => {
    scroll.restart()
    setPhase('ready')
    camera.open()
  }
  const markSaved = () => setTakes((list) => list.map((t, i) => (i === shown ? { ...t, saved: true } : t)))
  const save = async () => {
    try {
      if (await saveVideo(takes[shown].file)) markSaved()
    } catch {
      toast('Saving did not work. Try again.')
    }
  }
  const edit = () => {
    keepDraft({ file: takes[shown].file, title, text, script }) // editing needs much memory, and a phone may close the page
    setEditing(true)
  }
  const leave = () => {
    takes.forEach((t) => URL.revokeObjectURL(t.url))
    dropDraft()
    onClose()
  }
  const close = async () => {
    if (recording) return finish()
    if (takes.some((t) => !t.saved) && !leaving) {
      camera.close()
      setPhase('review')
      return setLeaving(true)
    }
    leave()
  }

  const live = phase !== 'review' && phase !== 'saving'
  const wpm = (n) => {
    const next = Math.min(230, Math.max(80, look.wpm + n))
    change({ wpm: next })
    toast(`${next} words a minute`)
  }
  return (
    <Dialog id="rec" label="Teleprompter" onClose={close}>
      <div className="stage">
        <video className={`cam ${live ? '' : 'hidden'}`} ref={camera.video} muted playsInline autoPlay />
        {phase === 'review' && takes[shown] && !editing && <video className="take" key={takes[shown].url} src={takes[shown].url} controls playsInline />}
        <div className="top">
          <Close onClick={close} label={recording ? 'Stop recording' : 'Close teleprompter'} />
          {live && (
            <span className={recording ? 'on-air' : ''}>
              {recording && (scroll.moving ? 'Recording, ' : 'Recording, text paused, ')}
              {clock(scroll.left)} left
            </span>
          )}
          <button
            className="x"
            aria-label="Text settings"
            aria-expanded={options}
            disabled={!live || phase === 'countdown'}
            onClick={() => {
              if (!options) scroll.setMoving(false)
              setOptions(!options)
            }}
          >
            <Icon name="settings" />
          </button>
        </div>
        <button
          className="tp"
          ref={scroll.box}
          hidden={!live}
          aria-label="Script. Tap to pause or continue"
          onClick={() => phase !== 'countdown' && !scroll.atEnd() && scroll.setMoving(!scroll.moving)}
          style={{ width: `${look.width}%`, height: scroll.height, top: TOP[look.position], background: `rgb(22 20 58 / ${look.shade / 100})` }}
        >
          <div
            className="roll"
            ref={scroll.roll}
            style={{
              font: `${look.bold ? 700 : 400} ${look.size}px/${look.gap} "${look.font}", Tinos, serif`,
              textAlign: look.align, textTransform: look.caps ? 'uppercase' : 'none',
            }}
          >
            {sentences.map((s) => (
              <span key={s.end}>
                {s.text}
                {s.gap || ' '}
              </span>
            ))}
          </div>
          {look.marker && <i className="mk" style={{ top: Math.min(scroll.line, scroll.height / 3) + scroll.line / 2 - 7 }} />}
        </button>
        {phase === 'countdown' && (
          <div id="cd" role="status">
            {count > 0 && count}
          </div>
        )}
        <div className="ctl">
          {phase === 'saving' && <p role="status" className="working"><Ring /> Preparing your video</p>}
          {phase === 'review' && (
            <Review
              takes={takes} shown={shown} onShow={setShown} onSave={save} onEdit={edit} onAgain={again} leaving={leaving}
              onStay={() => setLeaving(false)} onLeave={close}
              onFilmed={onFilmed && (() => {
                onFilmed()
                leave()
              })}
            />
          )}
          {live && options && <Options look={look} change={change} text={text} onDone={() => setOptions(false)} />}
          {live && !options && (
            <>
              {camera.status === 'starting' && <p className="sm center">Starting your camera. Your phone may ask for permission.</p>}
              {camera.status === 'off' && phase === 'ready' && (
                <div className="center stack">
                  <p className="sm">{camera.problem}</p>
                  <button className="txt" onClick={camera.open}>
                    Try the camera again
                  </button>
                </div>
              )}
              {recording && !scroll.moving && scroll.atEnd() && <p className="center">Press the yellow button when you are done.</p>}
              <div className="controls">
                <button aria-label="Slower" className="round" onClick={() => wpm(-10)}>
                  <Icon name="minus" />
                </button>
                <button className="side" onClick={scroll.back}>
                  <Icon name="back" />
                  Back a sentence
                </button>
                {phase === 'countdown' ? (
                  <button className="recb on" aria-label="Cancel" onClick={cancel}>
                    <i />
                  </button>
                ) : (
                  <button className={`recb ${phase === 'rolling' ? 'on' : ''}`} aria-label={phase === 'rolling' ? 'Stop' : camera.status === 'on' ? 'Record' : 'Practice without recording'} disabled={camera.status === 'starting'} onClick={() => (phase === 'rolling' ? finish() : begin())}>
                    <i />
                  </button>
                )}
                <button className="side" onClick={scroll.restart}>
                  <Icon name="restart" />
                  Start over
                </button>
                <button aria-label="Faster" className="round" onClick={() => wpm(10)}>
                  <Icon name="plus" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      {editing && (
        <Suspense>
          <Editor file={takes[shown].file} title={title} scripts={[{ id: script, text }]} animate={Boolean(script)} onSaved={markSaved} onClose={() => setEditing(false)} />
        </Suspense>
      )}
    </Dialog>
  )
}

function Review({ takes, shown, onShow, onSave, onEdit, onFilmed, onAgain, leaving, onStay, onLeave }) {
  if (leaving) {
    return (
      <>
        <h3>Your video is not saved yet</h3>
        <p>If you close now, it is gone.</p>
        <div className="row">
          <button className="pri" onClick={onStay}>
            Go back
          </button>
          <button className="txt" onClick={onLeave}>
            Close without saving
          </button>
        </div>
      </>
    )
  }
  const { saved } = takes[shown]
  return (
    <>
      {takes.length > 1 && (
        <div className="chips" role="group" aria-label="Takes">
          {takes.map((t, i) => (
            <button key={t.url} aria-pressed={i === shown} onClick={() => onShow(i)}>
              Take {i + 1}
              {t.saved && ', saved'}
            </button>
          ))}
        </div>
      )}
      <div className="row">
        {!saved && (
          <button className="pri" onClick={onEdit}>
            Edit video
          </button>
        )}
        <button className="sec" onClick={onSave}>
          {saved ? 'Save again' : 'Save video'}
        </button>
        {saved && onFilmed && (
          <button className="pri" onClick={onFilmed}>
            Mark as filmed
          </button>
        )}
        {saved && (
          <button className="txt" onClick={onEdit}>
            Edit video
          </button>
        )}
        <button className="txt" onClick={onAgain}>
          Record again
        </button>
      </div>
      <p className="sm">The video exists only on this device until you save it. Terry keeps your last three takes while this is open.</p>
    </>
  )
}

const YES_NO = [
  [false, 'Off'],
  [true, 'On'],
]

function Options({ look, change, text, onDone }) {
  const range = (key, name, min, max, step, unit = '') => (
    <label>
      {name}
      <input type="range" min={min} max={max} step={step} value={look[key]} style={{ '--v': (look[key] - min) / (max - min) }} onChange={(e) => change({ [key]: Number(e.target.value) })} />
      <b>
        {look[key]}
        {unit}
      </b>
    </label>
  )
  const choice = (key, name, list) => (
    <label>
      {name}
      <select value={String(look[key])} onChange={(e) => change({ [key]: list.find(([v]) => String(v) === e.target.value)[0] })}>
        {list.map(([value, label]) => (
          <option key={label} value={String(value)}>
            {label}
          </option>
        ))}
      </select>
    </label>
  )
  const time = seconds(text, look.wpm)
  return (
    <>
      <div className="opts">
        <div className="row">
          <button className="sec" onClick={() => change(PRESETS.phone)}>
            Phone preset
          </button>
          <button className="sec" onClick={() => change(PRESETS.laptop)}>
            Laptop preset
          </button>
        </div>
        {range('size', 'Text size', 18, 72, 1)}
        {range('wpm', 'Words a minute', 80, 230, 5)}
        <label>
          Finish in
          <input type="range" min={seconds(text, 230)} max={seconds(text, 80)} value={time} style={{ '--v': (time - seconds(text, 230)) / Math.max(1, seconds(text, 80) - seconds(text, 230)) }} onChange={(e) => change({ wpm: Math.min(230, Math.max(80, Math.round((words(text) / Number(e.target.value)) * 60))) })} />
          <b>{time}s</b>
        </label>
        {range('lines', 'Lines shown', 2, 10, 1)}
        {range('width', 'Text width', 50, 96, 2)}
        {range('gap', 'Line spacing', 1.1, 2, 0.05)}
        {range('shade', 'Background', 0, 100, 5)}
        {choice('font', 'Font', FONTS)}
        {choice('position', 'Position', [['top', 'Top, near the lens'], ['middle', 'Middle'], ['bottom', 'Lower']])}
        {choice('align', 'Align', [['left', 'Left'], ['center', 'Centered']])}
        {choice('bold', 'Weight', [[true, 'Bold'], [false, 'Regular']])}
        {choice('marker', 'Reading marker', YES_NO)}
        {choice('caps', 'Capitals', YES_NO)}
        {choice('mirror', 'Mirror text', YES_NO)}
        {choice('shape', 'Video shape', [['vertical', 'Vertical, for Shorts and Reels'], ['camera', 'As the camera sees it']])}
        {choice('repair', 'Sideways repair', [['auto', 'Automatic'], ['on', 'Always'], ['off', 'Never']])}
      </div>
      <button className="pri" onClick={onDone}>
        Done
      </button>
    </>
  )
}
