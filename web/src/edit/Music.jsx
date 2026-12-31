import { useEffect, useMemo, useRef, useState } from 'react'
import { toEdited } from './cuts.js'
import { gainFor, level, LICENSE, openMusic, TRACKS } from './music.js'

const VOLUME = 'terry:music-volume'
const loadVolume = () => {
  try {
    const saved = Number(localStorage.getItem(VOLUME) ?? 50)
    return saved >= 0 && saved <= 100 ? saved : 50
  } catch {
    return 50
  }
}

/** The chosen music, and its sound during the preview. `video`: the ref of the preview's video. `sound`: the recording. */
export function useMusic({ video, sound, keep }) {
  const [choice, setChoice] = useState({ id: 'off', state: 'none' }) // none, loading, ready, failed
  const [volume, setLevel] = useState(loadVolume)
  const context = useRef()
  const latest = useRef(0)
  useEffect(() => () => context.current?.close(), [])
  const voice = useMemo(() => (sound ? level(sound.getChannelData(0), sound.sampleRate) : 0), [sound])
  const gain = choice.state === 'ready' ? gainFor(volume, voice, choice.level) : 0

  const pick = async (id, file) => {
    const turn = ++latest.current
    if (id === 'off') return setChoice({ id, state: 'none' })
    // A phone only lets a tap start sound, so this comes before anything slow.
    context.current ??= new AudioContext()
    context.current.resume()
    const name = file?.name
    setChoice({ id, name, state: 'loading' })
    const next = await openMusic(file ?? TRACKS.find((t) => t.id === id).url, context.current).then(
      (music) => ({ id, name, state: 'ready', ...music }),
      (error) => ({ id, name, state: 'failed', error: error.message }),
    )
    if (turn === latest.current) setChoice(next)
  }
  const setVolume = (next) => {
    setLevel(next)
    try {
      localStorage.setItem(VOLUME, next)
    } catch {
      /* it still counts for this video */
    }
  }

  // iPhones ignore the volume of an <audio> element, so the preview plays the music through Web Audio.
  const loud = useRef()
  loud.current = gain
  useEffect(() => {
    if (choice.state !== 'ready') return
    const out = new GainNode(context.current, { gain: loud.current })
    out.connect(context.current.destination)
    let playing = null // { node, from, at }
    const stop = () => {
      playing?.node.stop()
      playing = null
    }
    let frame = requestAnimationFrame(function follow() {
      frame = requestAnimationFrame(follow)
      const { current: player } = video
      out.gain.setTargetAtTime(loud.current, context.current.currentTime, 0.03)
      if (!player || player.paused) return stop()
      if (player.seeking) return
      const time = toEdited(player.currentTime, keep)
      const now = context.current.currentTime
      if (playing && Math.abs(playing.from + now - playing.at - time) < 0.5) return
      stop()
      if (context.current.state !== 'running') context.current.resume()
      const node = new AudioBufferSourceNode(context.current, { buffer: choice.sound, loop: true })
      node.connect(out)
      node.start(0, time % choice.sound.duration)
      playing = { node, from: time, at: now }
    })
    return () => {
      cancelAnimationFrame(frame)
      stop()
      out.disconnect()
    }
  }, [choice, keep, video])

  return { ...choice, volume, setVolume, pick, mix: gain ? { sound: choice.sound, gain } : null }
}

export default function Music({ music }) {
  const { id, name, state, error, volume, setVolume, pick } = music
  const track = TRACKS.find((t) => t.id === id)
  const input = useRef()
  return (
    <>
      <div className="chips" role="group" aria-label="Music">
        <button aria-pressed={id === 'off'} onClick={() => pick('off')}>
          No music
        </button>
        {TRACKS.map((t) => (
          <button key={t.id} aria-pressed={t.id === id} onClick={() => pick(t.id)}>
            {t.name}
          </button>
        ))}
        <button aria-pressed={id === 'own'} onClick={() => input.current.click()}>
          Your own music
        </button>
      </div>
      <input
        ref={input} type="file" accept="audio/*,.mp3,.m4a,.wav" hidden
        onChange={(e) => {
          const [file] = e.target.files
          if (file) pick('own', file)
          e.target.value = ''
        }}
      />
      {state === 'loading' && <p role="status">Opening the music</p>}
      {state === 'failed' && <p role="alert">{error}</p>}
      {id !== 'off' && state !== 'failed' && (
        <>
          <label className="sm">
            Music volume
            <input type="range" min="0" max="100" step="5" value={volume} aria-valuetext={volume ? `${volume} percent` : 'Silent'} onChange={(e) => setVolume(Number(e.target.value))} />
          </label>
          <p className="sm">Play the video to hear both. The music always stays quieter than your voice.</p>
        </>
      )}
      {track && (
        <p className="sm">
          {track.name} by {track.artist}. Free to use anywhere, without credit: <a href={LICENSE} target="_blank" rel="noreferrer">license</a>, <a href={track.source} target="_blank" rel="noreferrer">source</a>.
        </p>
      )}
      {id === 'own' && state === 'ready' && <p className="sm">{name}. Only use music that you are allowed to post.</p>}
    </>
  )
}
