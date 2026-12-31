import { useEffect, useMemo, useRef, useState } from 'react'
import '@fontsource-variable/caveat'
import '@fontsource-variable/instrument-sans'
import { get, post } from './api.js'
import { group, onEdited, overlap, spellLikeScript } from './edit/captions.js'
import { Composer, isBusy } from './edit/compose.js'
import { findSpeech, PACES, toEdited, total } from './edit/cuts.js'
import { loadFonts, STYLES } from './edit/draw.js'
import { readFrames } from './edit/frames.js'
import Music, { Terms, useMusic } from './edit/Music.jsx'
import { Animations, Captions, Deaf, Silences, Transitions, Words } from './edit/panels.jsx'
import { withPaper } from './edit/paper.js'
import Paper, { usePaper } from './edit/Paper.jsx'
import { clock, seek, toggle, useClock } from './edit/player.js'
import { anchor, onStage, TRANSITIONS, transitions } from './edit/scenes.js'
import Timeline from './edit/Timeline.jsx'
import { canEdit, drawCaption, listen, makeVideo, readSound } from './edit/video.js'
import { keepAwake, saveVideo, toFile } from './recorder.js'
import { Close, Dialog, Icon, Terry, toast, Typed } from './ui.jsx'
import './edit/editor.css'

const KEY = 'terry:editor'
const START = { pace: 'normal', captions: true, place: 'lower', style: 'blueprint', layout: 'split' }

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
  const [tool, setTool] = useState(() => (matchMedia('(min-width: 900px)').matches ? 'cuts' : null)) // the open one. On a phone the video comes first.
  const [about, setAbout] = useState(null) // the script that this video reads
  const [join, setJoin] = useState('off')
  const [plan, setPlan] = useState({ state: 'none', scenes: [] }) // none, working, done
  const [frames, setFrames] = useState([])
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
      if (signal.aborted) return
      // The timeline works without its pictures too.
      setFrames(await readFrames(file, 40, signal).catch(() => []))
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

  const paper = usePaper({ captions, keep, script: about })
  const music = useMusic({ video: player, sound, keep })
  const animated = useMemo(() => (keep.length ? onStage(plan.scenes, keep) : []), [plan.scenes, keep])
  const look = useMemo(
    () => ({ scenes: withPaper(animated, paper.scenes), joints: transitions(keep, join), style: options.style, layout: options.layout }),
    [animated, paper.scenes, keep, join, options.style, options.layout],
  )

  const pick = (next) => {
    setFixing(false)
    setTool(next === tool ? null : next)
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
  /** Stop at a moment of the recording. */
  const show = (time) => {
    player.current.pause()
    player.current.currentTime = time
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
        file, sound, keep, captions: shown, place: options.place, look, music: music.mix, signal,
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
  const cut = before - after
  const working = plan.state === 'working'
  const again = () => hear(sound, begin())
  // `state` is what the tool does now. `on`: it changes the video.
  const tools = [
    {
      id: 'cuts', name: 'Silences', icon: 'silences', on: cut >= 0.1, state: options.pace === 'off' ? 'Off' : cut < 0.1 ? 'None' : `−${cut.toFixed(1)} s`,
      panel: () => <Silences pace={options.pace} onPick={(pace) => change({ pace })} before={before} after={after} />,
    },
    {
      id: 'captions', name: 'Captions', icon: 'captions', on: shown.length > 0, state: deaf ? 'No words' : !options.captions ? 'Off' : options.place === 'middle' ? 'Middle' : 'Lower',
      panel: () => fixing
        ? <Words captions={captions} setCaptions={setCaptions} onShow={(caption) => show(caption.start + 0.05)} />
        : (
          <Captions
            place={options.captions ? options.place : 'off'} onPick={(place) => change(place === 'off' ? { captions: false } : { captions: true, place })}
            onFix={() => setFixing(true)} deaf={deaf} onRetry={again}
          />
        ),
    },
    animate && {
      id: 'animations', name: 'Animations', icon: 'animations', on: animated.length > 0, state: working ? 'Planning' : animated.length ? STYLES[options.style].name : 'None',
      panel: () => deaf || !captions.length
        ? <Deaf why={`Animations need the words of your video. ${deaf}`} onRetry={again} />
        // Near the end of a scene everything in it is drawn.
        : <Animations plan={plan} options={options} onChange={change} onGenerate={generate} onHide={hide} onShow={(s) => show(s.start + (s.end - s.start) * 0.8)} known={Boolean(about)} />,
    },
    {
      id: 'transitions', name: 'Transitions', icon: 'transitions', on: look.joints.length > 0, state: join === 'off' ? 'Off' : TRANSITIONS[join],
      panel: () => <Transitions join={join} onPick={setJoin} cuts={keep.length - 1} count={look.joints.length} />,
    },
    {
      id: 'paper', name: 'Paper', icon: 'papers', on: paper.scenes.length > 0,
      state: paper.state === 'loading' ? 'Loading' : paper.scenes.length ? `${paper.scenes.length} ${paper.scenes.length === 1 ? 'time' : 'times'}` : 'Off',
      panel: () => (
        <Paper
          paper={paper} keep={keep} time={() => toEdited(player.current.currentTime, keep)}
          // Near the end the page shows the title and the abstract together.
          onShow={(time) => {
            player.current.pause()
            seek(player, keep, Math.min(time + 4.8, after - 1))
          }}
        />
      ),
    },
    {
      id: 'music', name: 'Music', icon: 'music', on: Boolean(music.mix), state: music.state === 'loading' ? 'Opening' : music.id === 'off' || music.state === 'failed' ? 'Off' : `${music.volume}%`,
      panel: () => <Music music={music} onListen={() => player.current.pause()} />,
    },
  ].filter(Boolean)
  const open = phase === 'ready' && tools.find((t) => t.id === tool)

  return (
    <Dialog id="edit" label="Edit video" onClose={onClose}>
      <div className={`cutter ${phase} ${open ? 'open' : ''}`}>
        <div className="bar">
          <Close onClick={onClose} label="Close the editor" />
          {phase === 'ready' && <Clock video={player} keep={keep} />}
          {phase === 'ready' && (
            <button className="pri" onClick={make} disabled={working} aria-label="Save edited video">
              Save
            </button>
          )}
        </div>
        <div className="screen">
          {phase === 'done' ? <video src={result.url} controls playsInline /> : <Preview video={player} url={url} keep={keep} captions={shown} place={options.place} look={look} still={phase === 'making'} />}
          {phase === 'ready' && !open && <Start video={player} keep={keep} />}
          {(phase === 'reading' || phase === 'making') && <Busy {...step} />}
        </div>
        {phase === 'ready' && (
          <>
            <Timeline video={player} keep={keep} frames={frames} marks={look.scenes} joints={look.joints} music={Boolean(music.mix)} />
            {open && (
              <section className="panel" key={`${open.id}${fixing}`} aria-label={open.name}>
                <div className="row sp nowrap">
                  <h2>{fixing ? 'Fix words' : open.name}</h2>
                  <button className="x" aria-label={fixing ? 'Back to captions' : `Close ${open.name}`} onClick={() => (fixing ? setFixing(false) : setTool(null))}>
                    <Icon name="check" />
                  </button>
                </div>
                {open.panel()}
              </section>
            )}
            {problem && <p className="problem" role="alert">{problem}</p>}
            <div className="tools" role="group" aria-label="Tools">
              {tools.map((t) => (
                <button key={t.id} aria-expanded={t === open} className={t.on ? 'on' : ''} onClick={() => pick(t.id)}>
                  <Icon name={t.icon} />
                  <span>{t.name}</span>
                  <small>{t.state}</small>
                </button>
              ))}
            </div>
          </>
        )}
        {phase !== 'ready' && (
          <div className="say">
            {(phase === 'reading' || phase === 'making') && (
              <>
                <h2>Keep Terry open</h2>
                <p className="soft">{phase === 'making' ? 'Terry puts your video together. Then you can save it.' : 'Terry finds the silences and writes your captions. The video stays on this device.'}</p>
              </>
            )}
            {phase === 'failed' && (
              <>
                <h2>This video can’t be edited here</h2>
                <p role="alert">{step.name}</p>
                <button className="sec wide" onClick={() => save(file)}>
                  Save without editing
                </button>
              </>
            )}
            {phase === 'done' && (
              <>
                <h2 role="status">
                  <Typed text={saved ? 'Saved' : 'Your video is ready'} />
                </h2>
                <button className="pri wide" onClick={() => save(result.file)}>
                  {saved ? 'Save again' : 'Save to this device'}
                </button>
                <button className="sec wide" onClick={() => setPhase('ready')}>
                  Change something
                </button>
                {music.credit && <Terms song={music.song} />}
                <p className="sm soft">Your original video is not changed.</p>
              </>
            )}
          </div>
        )}
      </div>
    </Dialog>
  )
}

function Clock({ video, keep }) {
  const { time } = useClock(video, keep)
  return (
    <span className="num">
      {clock(time)} <span className="soft">of {clock(total(keep))}</span>
    </span>
  )
}

/** A large sign to play, until the video has moved for the first time. The video itself is the button. */
function Start({ video, keep }) {
  const { time, playing } = useClock(video, keep)
  if (time > 0.05 || playing) return null
  return (
    <span className="start" aria-hidden="true">
      <Icon name="play" />
    </span>
  )
}

const Busy = ({ name, share }) => (
  <div className="busy-now">
    <Terry busy />
    {share > 0 && <b className="num" aria-hidden="true">{Math.round(share * 100)}%</b>}
    <p role="status">{name}</p>
    <progress value={share} aria-label={name} />
  </div>
)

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
        ref={video} src={url} playsInline preload="auto" onClick={() => !still && keep.length && toggle(video, keep)}
        onLoadedMetadata={(e) => (e.target.currentTime = keep[0]?.start || 0.01)}
      />
      <canvas ref={canvas} />
    </>
  )
}
