import { useEffect, useMemo, useRef, useState } from 'react'
import { copy, Icon, Ring, toast } from '../ui.jsx'
import { toEdited } from './cuts.js'
import { creditFor, GENRES, loadLibrary, search } from './library.js'
import { gainFor, level, openMusic, TRACKS } from './music.js'
import { Tiles } from './panels.jsx'
import { clock } from './player.js'

const VOLUME = 'terry:music-volume'
const loadVolume = () => {
  try {
    const saved = Number(localStorage.getItem(VOLUME) ?? 50)
    return saved >= 0 && saved <= 100 ? saved : 50
  } catch {
    return 50
  }
}

const NONE = { id: 'off', song: null, state: 'none' } // or loading, ready, failed

/** The chosen music, and its sound during the preview. `video`: the ref of the preview's video. `sound`: the recording. */
export function useMusic({ video, sound, keep }) {
  const [choice, setChoice] = useState(NONE)
  const [volume, setLevel] = useState(loadVolume)
  const context = useRef()
  const latest = useRef(0)
  useEffect(() => () => context.current?.close(), [])
  const voice = useMemo(() => (sound ? level(sound.getChannelData(0), sound.sampleRate) : 0), [sound])
  const gain = choice.state === 'ready' ? gainFor(volume, voice, choice.level) : 0

  /** `song`: null for no music, one from Terry's list or the library, or { id: 'own', name, file }. */
  const pick = async (song) => {
    const turn = ++latest.current
    if (!song) return setChoice(NONE)
    // A phone only lets a tap start sound, so this comes before anything slow.
    context.current ??= new AudioContext()
    context.current.resume()
    setChoice({ id: song.id, song, state: 'loading' })
    const next = await openMusic(song.file ?? song, context.current).then(
      (music) => ({ id: song.id, song, state: 'ready', ...music }),
      (error) => ({ id: song.id, song, state: 'failed', error: error.message }),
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

  return { ...choice, volume, setVolume, pick, mix: gain ? { sound: choice.sound, gain } : null, credit: gain && choice.id !== 'own' ? creditFor(choice.song) : '' }
}

const Note = ({ name }) => <Icon name={name} />
const LIST = [['off', 'No music', <Note key="n" name="close" />], ['own', 'Your own', <Note key="n" name="plus" />], ...TRACKS.map((t) => [t.id, t.name, <Note key="n" name="music" />])]

/** `onListen`: a song plays by itself now, so the video has to stop. */
export default function Music({ music, onListen }) {
  const { id, song, state, error, volume, setVolume, pick } = music
  const [query, setQuery] = useState('')
  const input = useRef()
  return (
    <>
      {song && (
        <div className="song">
          <p role="status">
            {state === 'loading' && <Ring />}
            <b>{song.name}</b>
            {song.artist && ` by ${song.artist}`}
          </p>
          <button className="sec" onClick={() => pick(null)}>
            Remove
          </button>
        </div>
      )}
      {state === 'failed' && <p role="alert">{error}</p>}
      {song && state !== 'failed' && (
        <label>
          <span className="row sp nowrap">
            Music volume <span className="num soft">{volume ? `${volume}%` : 'Silent'}</span>
          </span>
          <input type="range" min="0" max="100" step="5" value={volume} style={{ '--v': volume / 100 }} aria-valuetext={volume ? `${volume} percent` : 'Silent'} onChange={(e) => setVolume(Number(e.target.value))} />
          <span className="sm soft">Even at 100% the music stays quieter than your voice.</span>
        </label>
      )}
      {state === 'ready' && id !== 'own' && <Terms song={song} />}
      {state === 'ready' && id === 'own' && <p className="sm soft">Only use music that you are allowed to post.</p>}
      <input type="search" value={query} placeholder="Search songs, artists or moods" aria-label="Search the Free Music Archive" enterKeyHint="search" onChange={(e) => setQuery(e.target.value)} />
      <div className="chips" role="group" aria-label="Kinds of music">
        {GENRES.map((genre) => (
          <button key={genre} aria-pressed={query === genre} onClick={() => setQuery(query === genre ? '' : genre)}>
            {genre}
          </button>
        ))}
      </div>
      {query.trim() ? (
        <Results query={query} chosen={id} onPick={pick} onListen={onListen} />
      ) : (
        <Tiles
          name="Music" className="three" value={id} list={LIST}
          onPick={(next) => (next === 'own' ? input.current.click() : pick(TRACKS.find((t) => t.id === next) ?? null))}
        />
      )}
      <input
        ref={input} type="file" accept="audio/*,.mp3,.m4a,.wav" hidden aria-label="Your own music"
        onChange={(e) => {
          const [file] = e.target.files
          if (file) pick({ id: 'own', name: file.name, file })
          e.target.value = ''
        }}
      />
    </>
  )
}

const Links = ({ song }) => (
  <>
    <a href={song.source} target="_blank" rel="noreferrer">Source</a>, <a href={song.license} target="_blank" rel="noreferrer">license</a>.
  </>
)

/** What a person has to do to post this song. */
export function Terms({ song }) {
  if (song.free) return <p className="sm soft">Free to use on every platform, without credit. <Links song={song} /></p>
  return (
    <>
      <p className="sm">This song is free, but its artist must be named. Put the credit in the text of your post. <Links song={song} /></p>
      <button className="sec wide" onClick={() => copy(creditFor(song))}>
        Copy the credit
      </button>
    </>
  )
}

const PAGE = 20

function Results({ query, chosen, onPick, onListen }) {
  const [all, setAll] = useState(null)
  const [error, setError] = useState('')
  const [free, setFree] = useState(false)
  const [most, setMost] = useState(PAGE)
  const [playing, setPlaying] = useState(null) // the id of the song that plays by itself
  const player = useRef()
  const load = () => {
    setError('')
    loadLibrary().then(setAll, (e) => setError(e.message))
  }
  useEffect(load, [])
  useEffect(() => setMost(PAGE), [query, free])
  useEffect(() => () => player.current?.pause(), [])
  const found = useMemo(() => (all ? search(all, query).filter((s) => s.free || !free) : []), [all, query, free])

  const stop = () => {
    player.current?.pause()
    setPlaying(null)
  }
  const listen = (song) => {
    if (playing === song.id) return stop()
    onListen()
    player.current ??= new Audio()
    const { current: audio } = player
    audio.src = song.url
    audio.volume = 0.6
    audio.onended = stop
    setPlaying(song.id)
    audio.play().catch((e) => {
      // Another song took its place.
      if (e.name === 'AbortError') return
      setPlaying(null)
      toast('This song did not play. Try another one.')
    })
  }

  if (error) {
    return (
      <>
        <p role="alert">{error}</p>
        <button className="sec wide" onClick={load}>
          Try again
        </button>
      </>
    )
  }
  if (!all) return <p role="status"><Ring /> Opening the song list</p>
  return (
    <>
      <div className="row sp nowrap">
        <span className="soft" role="status">{found.length ? `${found.length.toLocaleString('en')} ${found.length === 1 ? 'song' : 'songs'}` : 'No song found'}</span>
        <label className="row nowrap">
          No credit needed
          <input type="checkbox" role="switch" className="switch" checked={free} onChange={(e) => setFree(e.target.checked)} />
        </label>
      </div>
      {!found.length && <p className="sm soft">Try one word, such as calm, piano or happy.</p>}
      {found.length > 0 && (
        <ul className="plain scenes songs">
          {found.slice(0, most).map((song) => (
            <li key={song.id}>
              <button aria-label={`${playing === song.id ? 'Stop' : 'Listen to'} ${song.name} by ${song.artist}`} onClick={() => listen(song)}>
                <Icon name={playing === song.id ? 'pause' : 'play'} />
                <span>
                  {song.name}
                  <small>{song.artist}, {clock(song.length)}{song.free ? ', no credit needed' : ''}</small>
                </span>
              </button>
              <button
                className="sec" disabled={chosen === song.id} aria-label={`Use ${song.name}`}
                onClick={() => {
                  stop()
                  onPick(song)
                }}
              >
                {chosen === song.id ? 'Chosen' : 'Use'}
              </button>
            </li>
          ))}
        </ul>
      )}
      {found.length > most && (
        <button className="sec wide" onClick={() => setMost(most + PAGE)}>
          Show more
        </button>
      )}
    </>
  )
}
