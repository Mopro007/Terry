import { useEffect, useMemo, useRef, useState } from 'react'
import '@fontsource-variable/caveat'
import '@fontsource-variable/instrument-sans'
import { get, post } from './api.js'
import { group, onEdited, overlap, rewrite, spellLikeScript, textOf } from './edit/captions.js'
import { Composer, isBusy, LAYOUTS } from './edit/compose.js'
import { findSpeech, fromEdited, PACES, toEdited, total } from './edit/cuts.js'
import { drawBack, drawScene, loadFonts, STYLES } from './edit/draw.js'
import { anchor, onStage, TRANSITIONS, transitions } from './edit/scenes.js'
import { canEdit, drawCaption, listen, makeVideo, readSound } from './edit/video.js'
import { keepAwake, saveVideo, toFile } from './recorder.js'
import { Close, Dialog, toast } from './ui.jsx'
import './edit/editor.css'

const KEY = 'terry:editor'
const START = { pace: 'normal', captions: true, place: 'lower', style: 'blueprint', layout: 'split' }
const TOOLS = { cuts: 'Silences', captions: 'Captions', animations: 'Add animations', transitions: 'Add transitions' }
const clock = (s) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`

function load() {
  try {
    return { ...START, ...JSON.parse(localStorage.getItem(KEY)) }
  } catch {
    return START
  }
}

/** Plan the animations in the background. The app asks until the plan is there. */
async function planScenes(words, script, signal) {
  const { id } = await post('/animations', { words, script })
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    signal.throwIfAborted()
    const plan = await get(`/animations/${id}`)
    if (plan.state === 'failed') throw new Error(plan.error)
    if (plan.state === 'done') return plan
  }
}

/**
 * Cut the silences and add captions, transitions and animations. The video never leaves this device.
 * `scripts`: [{ id, text }] that the video may be reading from. `animate`: the AI is available here.
 */
export default function Editor({ file, title, scripts, animate, onSaved, onClose }) {
  const [options, setOptions] = useState(load)
  const [phase, setPhase] = useState('reading') // reading, ready, making, done, failed
  const [step, setStep] = useState({ name: 'Reading the sound' })
  const [sound, setSound] = useState(null)
  const [captions, setCaptions] = useState([])
  const [deaf, setDeaf] = useState('') // why there are no captions
  const [fixing, setFixing] = useState(false)
  const [result, setResult] = useState(null)
  const [saved, setSaved] = useState(false)
  const [problem, setProblem] = useState('') // why the video was not made
  const [tool, setTool] = useState('cuts')
  const [about, setAbout] = useState(null) // the script that this video reads
  const [join, setJoin] = useState('off')
  const [plan, setPlan] = useState({ state: 'none', scenes: [] }) // none, working, done
  const planning = useRef()
  const player = useRef()
  const job = useRef()
  const url = useMemo(() => URL.createObjectURL(file), [file])
  useEffect(() => () => URL.revokeObjectURL(url), [url])
  useEffect(() => () => result && URL.revokeObjectURL(result.url), [result])
  useEffect(() => keepAwake(), [])
  useEffect(() => () => planning.current?.abort(), [])

  const change = (update) => {
    const next = { ...options, ...update }
    setOptions(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      /* the choice still counts for this video */
    }
  }
  /** Start a job that ends when the editor closes. */
  const begin = () => {
    job.current?.abort()
    job.current = new AbortController()
    return job.current.signal
  }

  const hear = async (audio, signal) => {
    setPhase('reading')
    setDeaf('')
    setStep({ name: 'Getting ready for your voice' })
    try {
      const speech = findSpeech(audio.getChannelData(0), audio.sampleRate, PACES.normal)
      const words = await listen(audio, speech, ({ step: name, share }) => setStep({ name: name === 'download' ? 'Downloading the speech model, only this once' : 'Listening to your words', share }), signal)
      const [script] = scripts.map((s) => ({ ...s, match: overlap(words, s.text) })).sort((a, b) => b.match - a.match)
      setCaptions(group(spellLikeScript(words, script?.text)))
      setAbout(script?.match > 0.3 ? script.id : null)
      // The words moved, so a plan for the old ones no longer fits.
      setPlan({ state: 'none', scenes: [] })
      if (!words.length) setDeaf('Terry heard no words in this video.')
    } catch (error) {
      if (signal.aborted) return
      console.error(error)
      setDeaf('Captions did not work this time. Check your internet connection and try again. You can still cut the silences.')
    }
    if (!signal.aborted) setPhase('ready')
  }

  useEffect(() => {
    const signal = begin()
    const read = async () => {
      if (!canEdit()) throw new Error('This browser can’t edit video. On an iPhone, Terry needs iOS 26 or newer.')
      const audio = await readSound(file)
      if (signal.aborted) return
      setSound(audio)
      await hear(audio, signal)
    }
    read().catch((error) => {
      if (signal.aborted) return
      setStep({ name: error.message })
      setPhase('failed')
    })
    return () => job.current.abort()
    // Only once for each video.
  }, [file]) // eslint-disable-line

  const keep = useMemo(() => (sound ? findSpeech(sound.getChannelData(0), sound.sampleRate, PACES[options.pace]) : []), [sound, options.pace])
  const shown = useMemo(() => (options.captions && keep.length ? onEdited(captions, keep) : []), [captions, keep, options.captions])

  const look = useMemo(
    () => ({ scenes: keep.length ? onStage(plan.scenes, keep) : [], joints: transitions(keep, join), style: options.style, layout: options.layout }),
    [plan.scenes, keep, join, options.style, options.layout],
  )

  const pick = (next) => {
    setTool(next)
    if (next === 'transitions' && join === 'off') setJoin('auto')
  }
  const generate = async () => {
    planning.current?.abort()
    planning.current = new AbortController()
    const { signal } = planning.current
    const words = captions.flatMap((c) => c.words).filter((w) => w.text)
    setPlan((old) => ({ ...old, state: 'working', error: '' }))
    try {
      const sent = words.map((w) => ({ text: w.text.slice(0, 60), start: toEdited(w.start, keep), end: toEdited(w.end, keep) }))
      const { scenes, sample, paper } = await planScenes(sent, about, signal)
      if (signal.aborted) return
      setPlan({ state: 'done', scenes: anchor(scenes, words), sample, paper, error: scenes.length ? '' : 'The AI found nothing to show in this video. You can try again.' })
    } catch (error) {
      if (!signal.aborted) setPlan((old) => ({ ...old, state: old.scenes.length ? 'done' : 'none', error: error.message }))
    }
  }
  const hide = (index) => setPlan((old) => ({ ...old, scenes: old.scenes.map((s, i) => (i === index ? { ...s, off: !s.off } : s)) }))
  const show = (scene) => {
    player.current.pause()
    // Near the end of a scene everything in it is drawn.
    player.current.currentTime = scene.start + (scene.end - scene.start) * 0.8
  }

  const make = async () => {
    const signal = begin()
    setFixing(false)
    setProblem('')
    setPhase('making')
    setStep({ name: 'Making your video', share: 0 })
    let last = 0
    try {
      const blob = await makeVideo({
        file, sound, keep, captions: shown, place: options.place, look, signal,
        onShare(share) {
          if (share - last < 0.01) return
          last = share
          setStep({ name: 'Making your video', share })
        },
      })
      const edited = toFile(blob, `${title} edited`)
      setResult({ file: edited, url: URL.createObjectURL(edited) })
      setSaved(false)
      setPhase('done')
    } catch (error) {
      if (signal.aborted) return
      console.error(error)
      setProblem(`The video was not made. ${error.message}`)
      setPhase('ready')
    }
  }
  const save = async (what) => {
    try {
      if (!(await saveVideo(what))) return
      setSaved(true)
      onSaved?.()
    } catch {
      toast('Saving did not work. Try again.')
    }
  }

  const before = sound?.duration ?? 0
  const after = total(keep)
  return (
    <Dialog id="edit" label="Edit video" onClose={onClose}>
      <div className="stage cutter">
        <div className="top">
          <Close onClick={onClose} label="Close the editor" />
          <span>{phase === 'done' ? 'Edited video' : 'Edit video'}</span>
          <span className="x" aria-hidden="true" />
        </div>
        <div className="screen">
          {phase === 'done' ? <video src={result.url} controls playsInline /> : <Preview video={player} url={url} keep={keep} captions={shown} place={options.place} look={look} still={phase === 'making'} />}
        </div>
        <div className="ctl">
          {(phase === 'reading' || phase === 'making') && (
            <>
              <p role="status">{step.name}</p>
              <progress value={step.share} aria-label={step.name} />
              <p className="sm">{phase === 'making' ? 'Keep Terry open. When this is done, you can save the video.' : 'Keep Terry open until this is done.'}</p>
            </>
          )}
          {phase === 'failed' && (
            <>
              <p role="alert">{step.name}</p>
              <div className="row">
                <button className="sec" onClick={() => save(file)}>
                  Save without editing
                </button>
              </div>
            </>
          )}
          {phase === 'ready' && fixing && <Words captions={captions} setCaptions={setCaptions} onDone={() => setFixing(false)} />}
          {phase === 'ready' && !fixing && (
            <>
              <Player video={player} keep={keep} scenes={look.scenes} />
              <div className="chips tools" role="group" aria-label="Tools">
                {Object.entries(TOOLS)
                  .filter(([key]) => animate || key !== 'animations')
                  .map(([key, name]) => (
                    <button key={key} aria-pressed={key === tool} onClick={() => pick(key)}>
                      {key === 'animations' && plan.scenes.length ? 'Animations' : key === 'transitions' && join !== 'off' ? 'Transitions' : name}
                    </button>
                  ))}
              </div>
              <div className="tool">
                {tool === 'cuts' && (
                  <>
                    <Choice name="Cut silences" value={options.pace} onPick={(pace) => change({ pace })} list={[['off', 'Off'], ['gentle', 'Gentle'], ['normal', 'Normal'], ['tight', 'Tight']]} />
                    <p className="sm">{before - after < 0.1 ? `Nothing to cut. ${clock(before)} long.` : `${(before - after).toFixed(1)} seconds of silence cut. ${clock(before)} becomes ${clock(after)}.`}</p>
                  </>
                )}
                {tool === 'captions' && (
                  <>
                    {captions.length > 0 && (
                      <Choice
                        name="Captions"
                        value={options.captions ? options.place : 'off'}
                        onPick={(place) => change(place === 'off' ? { captions: false } : { captions: true, place })}
                        list={[['off', 'Off'], ['lower', 'Lower'], ['middle', 'Middle']]}
                      />
                    )}
                    {captions.length > 0 && options.captions && (
                      <div>
                        <button className="sec" onClick={() => setFixing(true)}>
                          Fix words
                        </button>
                      </div>
                    )}
                    {deaf && <Deaf why={deaf} onRetry={() => hear(sound, begin())} />}
                  </>
                )}
                {tool === 'animations' && (deaf || !captions.length ? (
                  <Deaf why={`Animations need the words of your video. ${deaf}`} onRetry={() => hear(sound, begin())} />
                ) : (
                  <Animations plan={plan} options={options} onChange={change} onGenerate={generate} onHide={hide} onShow={show} known={Boolean(about)} />
                ))}
                {tool === 'transitions' && (
                  <>
                    <Choice name="Transitions between cuts" value={join} onPick={setJoin} list={[['off', 'Off'], ...Object.entries(TRANSITIONS)]} />
                    <p className="sm">
                      {keep.length < 2 ? 'This video has no cuts yet. Transitions appear where a silence is cut out.' : look.joints.length ? `Added to ${look.joints.length === 1 ? '1 cut' : `${look.joints.length} cuts`}. Play the video to see them.` : 'The parts follow each other directly.'}
                    </p>
                  </>
                )}
              </div>
              {problem && <p role="alert">{problem}</p>}
              <div className="row">
                <button className="pri" onClick={make} disabled={plan.state === 'working'}>
                  Save edited video
                </button>
              </div>
              {tool === 'cuts' && <p className="sm">This is a preview. Terry makes the video first, then you save it to your device.</p>}
            </>
          )}
          {phase === 'done' && (
            <>
              <p role="status">{saved ? 'Saved.' : 'Your edited video is ready. Tap once more to save it.'}</p>
              <div className="row">
                <button className="pri" onClick={() => save(result.file)}>
                  {saved ? 'Save again' : 'Save to this device'}
                </button>
                <button className="txt" onClick={() => setPhase('ready')}>
                  Change something
                </button>
              </div>
              <p className="sm">Your original video is not changed.</p>
            </>
          )}
        </div>
      </div>
    </Dialog>
  )
}

const Choice = ({ name, value, list, onPick }) => (
  <div>
    <p className="sm">{name}</p>
    <div className="chips" role="group" aria-label={name}>
      {list.map(([key, label]) => (
        <button key={key} aria-pressed={key === value} onClick={() => onPick(key)}>
          {label}
        </button>
      ))}
    </div>
  </div>
)

const Deaf = ({ why, onRetry }) => (
  <>
    <p className="sm">{why}</p>
    <div>
      <button className="sec" onClick={onRetry}>
        Try captions again
      </button>
    </div>
  </>
)

/** Choose a style, let the AI plan the scenes, and leave out the ones that do not help. */
function Animations({ plan, options, onChange, onGenerate, onHide, onShow, known }) {
  const working = plan.state === 'working'
  const { scenes } = plan
  return (
    <>
      <p className="sm">Animation style</p>
      <div className="chips styles" role="group" aria-label="Animation style">
        {Object.entries(STYLES).map(([key, { name }]) => (
          <button key={key} aria-pressed={key === options.style} onClick={() => onChange({ style: key })}>
            <Sample style={key} />
            {name}
          </button>
        ))}
      </div>
      {plan.error && <p role="alert">{plan.error}</p>}
      {working && (
        <>
          <p role="status">Planning your animations. This can take a minute.</p>
          <progress aria-label="Planning your animations" />
        </>
      )}
      <div>
        <button className={scenes.length ? 'sec' : 'pri'} disabled={working} onClick={onGenerate}>
          {scenes.length ? 'Generate again' : 'Generate animations'}
        </button>
      </div>
      <Choice name="Place" value={options.layout} onPick={(layout) => onChange({ layout })} list={Object.entries(LAYOUTS)} />
      {scenes.map((scene, i) => (
        <div className="row sp nowrap scene" key={scene.start}>
          <button className="txt" onClick={() => onShow(scene)}>
            {scene.title || 'Scene'}
          </button>
          <button className="sec" aria-pressed={!scene.off} aria-label={`${scene.off ? 'Show' : 'Hide'} ${scene.title}`} onClick={() => onHide(i)}>
            {scene.off ? 'Show' : 'Hide'}
          </button>
          {scene.check?.length > 0 && !scene.off && <p className="sm">Check this number: {scene.check.join(', ')}. It is not in the paper or in your words.</p>}
        </div>
      ))}
      {plan.sample && <p className="sm">These are sample scenes. With an AI key, Terry plans scenes for your video.</p>}
      <p className="sm">
        {known ? 'The AI reads the paper and the words of your video' : 'The AI reads the words of your video. It matches none of your scripts, so no paper is used'}. The video itself stays on this device.
        {scenes.length > 0 && ' You can change the style and the place without generating again.'}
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
  return <canvas ref={canvas} width="168" height="120" aria-hidden="true" />
}

const Words = ({ captions, setCaptions, onDone }) => (
  <>
    <div className="words">
      {captions.map((caption, i) => (
        <input
          key={caption.start}
          type="text"
          aria-label={`Caption ${i + 1}`}
          defaultValue={textOf(caption)}
          onBlur={(e) => e.target.value !== textOf(caption) && setCaptions((list) => list.map((c, n) => (n === i ? rewrite(c, e.target.value) : c)))}
        />
      ))}
    </div>
    <p className="sm">Empty a line to hide that caption.</p>
    <button className="pri" onClick={onDone}>
      Done
    </button>
  </>
)

/** Play the video and move through it, on the clock of the edited video. */
function Player({ video, keep, scenes }) {
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const length = total(keep)
  useEffect(() => {
    let frame = requestAnimationFrame(function step() {
      frame = requestAnimationFrame(step)
      if (!video.current) return
      setTime(Math.round(toEdited(video.current.currentTime, keep) * 10) / 10)
      setPlaying(!video.current.paused)
    })
    return () => cancelAnimationFrame(frame)
  }, [video, keep])
  return (
    <div className="row nowrap player">
      <button className="sec" onClick={() => toggle(video.current, keep)}>
        {playing ? 'Pause' : 'Play'}
      </button>
      <div className="grow">
        <input
          type="range" min="0" max={length} step="0.1" value={Math.min(time, length)} aria-label="Position in the video" aria-valuetext={clock(time)}
          onChange={(e) => (video.current.currentTime = fromEdited(Number(e.target.value), keep))}
        />
        <div className="marks" aria-hidden="true">
          {scenes.map((s) => (
            <i key={s.start} style={{ left: `${(s.start / length) * 100}%`, width: `${((s.end - s.start) / length) * 100}%` }} />
          ))}
        </div>
      </div>
      <span className="sm num">
        {clock(time)} / {clock(length)}
      </span>
    </div>
  )
}

function toggle(player, keep) {
  if (!player.paused) return player.pause()
  if (keep.length && player.currentTime >= keep.at(-1).end - 0.05) player.currentTime = keep[0].start
  player.play().catch(() => {})
}

/** Play the recording as it will be: jump over the cuts and draw everything else on top, before any video is made. */
function Preview({ video, url, keep, captions, place, look, still }) {
  const canvas = useRef()
  const composer = useRef()
  useEffect(() => {
    loadFonts().catch(() => {})
  }, [])
  useEffect(() => {
    if (still) video.current.pause()
  }, [still, video])
  useEffect(() => {
    let frame = requestAnimationFrame(function draw() {
      frame = requestAnimationFrame(draw)
      const { current: player } = video
      const { current: sheet } = canvas
      if (!player?.videoWidth) return
      const time = player.currentTime
      if (keep.length && !player.paused && !player.seeking) {
        const next = keep.find((k) => time < k.end - 0.01)
        if (!next) player.pause()
        else if (time < next.start - 0.02) player.currentTime = next.start
      }
      const [w, h] = [player.videoWidth / 2, player.videoHeight / 2].map(Math.round)
      if (sheet.width !== w || sheet.height !== h) Object.assign(sheet, { width: w, height: h })
      const pen = sheet.getContext('2d')
      pen.clearRect(0, 0, w, h)
      if (!keep.length) return
      const edited = toEdited(time, keep)
      if (look.scenes.length || look.joints.length) {
        if (composer.current?.width !== w || composer.current.height !== h) composer.current = new Composer(w, h)
        // While the player jumps over a cut it has no picture, so the last one stays.
        if (!player.seeking && player.readyState >= 2) {
          const part = keep.findIndex((k) => time < k.end)
          if (time >= keep[part]?.start - 0.02) composer.current.see((under) => under.drawImage(player, 0, 0, w, h), part)
        }
        if (isBusy(look, edited, composer.current.part)) composer.current.draw(pen, look, edited)
      }
      drawCaption(pen, w, h, captions, edited, place)
    })
    return () => cancelAnimationFrame(frame)
  }, [video, keep, captions, place, look])
  return (
    <>
      {/* The first picture shows only after a jump on some phones. */}
      <video
        ref={video} src={url} playsInline preload="auto" onClick={() => !still && keep.length && toggle(video.current, keep)}
        onLoadedMetadata={(e) => (e.target.currentTime = keep[0]?.start || 0.01)}
      />
      <canvas ref={canvas} />
    </>
  )
}
