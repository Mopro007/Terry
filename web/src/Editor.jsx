import { useEffect, useMemo, useRef, useState } from 'react'
import { group, onEdited, overlap, rewrite, spellLikeScript, textOf } from './edit/captions.js'
import { findSpeech, PACES, toEdited, total } from './edit/cuts.js'
import { canEdit, drawCaption, listen, loadFont, makeVideo, readSound } from './edit/video.js'
import { keepAwake, saveVideo, toFile } from './recorder.js'
import { Close, Dialog, toast } from './ui.jsx'

const KEY = 'terry:editor'
const START = { pace: 'normal', captions: true, place: 'lower' }
const clock = (s) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`

function load() {
  try {
    return { ...START, ...JSON.parse(localStorage.getItem(KEY)) }
  } catch {
    return START
  }
}

/** Cut the silences and add captions, on this device. `scripts`: texts that the video may be reading from. */
export default function Editor({ file, title, scripts, onSaved, onClose }) {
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
  const job = useRef()
  const url = useMemo(() => URL.createObjectURL(file), [file])
  useEffect(() => () => URL.revokeObjectURL(url), [url])
  useEffect(() => () => result && URL.revokeObjectURL(result.url), [result])
  useEffect(() => keepAwake(), [])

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
      const script = scripts.toSorted((a, b) => overlap(words, b) - overlap(words, a))[0]
      setCaptions(group(spellLikeScript(words, script)))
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

  const make = async () => {
    const signal = begin()
    setFixing(false)
    setProblem('')
    setPhase('making')
    setStep({ name: 'Making your video', share: 0 })
    let last = 0
    try {
      const blob = await makeVideo({
        file, sound, keep, captions: shown, place: options.place, signal,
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
          {phase === 'done' ? <video src={result.url} controls playsInline /> : <Preview url={url} keep={keep} captions={shown} place={options.place} still={phase === 'making'} />}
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
              <p>{before - after < 0.1 ? `Nothing to cut. ${clock(before)} long.` : `${(before - after).toFixed(1)} seconds of silence cut. ${clock(before)} becomes ${clock(after)}.`}</p>
              <Choice name="Cut silences" value={options.pace} onPick={(pace) => change({ pace })} list={[['off', 'Off'], ['gentle', 'Gentle'], ['normal', 'Normal'], ['tight', 'Tight']]} />
              {captions.length > 0 && (
                <Choice
                  name="Captions"
                  value={options.captions ? options.place : 'off'}
                  onPick={(place) => change(place === 'off' ? { captions: false } : { captions: true, place })}
                  list={[['off', 'Off'], ['lower', 'Lower'], ['middle', 'Middle']]}
                />
              )}
              {deaf && <p className="sm">{deaf}</p>}
              {problem && <p role="alert">{problem}</p>}
              <div className="row">
                <button className="pri" onClick={make}>
                  Save edited video
                </button>
                {captions.length > 0 && options.captions && (
                  <button className="sec" onClick={() => setFixing(true)}>
                    Fix words
                  </button>
                )}
                {deaf && (
                  <button className="sec" onClick={() => hear(sound, begin())}>
                    Try captions again
                  </button>
                )}
              </div>
              <p className="sm">This is a preview. Terry makes the video first, then you save it to your device.</p>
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

/** Play the recording as it will be: jump over the cuts and draw the captions, before any video is made. */
function Preview({ url, keep, captions, place, still }) {
  const video = useRef()
  const canvas = useRef()
  useEffect(() => {
    loadFont().catch(() => {})
  }, [])
  useEffect(() => {
    if (still) video.current.pause()
  }, [still])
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
      if (keep.length) drawCaption(pen, w, h, captions, toEdited(time, keep), place)
    })
    return () => cancelAnimationFrame(frame)
  }, [keep, captions, place])
  return (
    <>
      <video ref={video} src={url} controls={!still} playsInline preload="auto" />
      <canvas ref={canvas} />
    </>
  )
}
