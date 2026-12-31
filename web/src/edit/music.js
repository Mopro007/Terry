/** Music under the voice. All of it happens on this device. */
import { loudness, percentile } from './cuts.js'

const files = import.meta.glob('./music/*.mp3', { query: '?url', import: 'default', eager: true })
const from = 'https://freemusicarchive.org/music/Komiku/Its_time_for_adventure_'
/**
 * CC0 1.0, so anybody may use them anywhere, without credit. `source` is the proof if a platform asks.
 * From 90 seconds of each song, at the same loudness.
 */
export const TRACKS = [
  { id: 'chill-out', name: 'Chill Out Theme', source: `${from}_vol_2/Komiku_-_Its_time_for_adventure_vol_2_-_02_Chill_Out_Theme` },
  { id: 'time', name: 'Time', source: `${from}_vol_2/Komiku_-_Its_time_for_adventure_vol_2_-_04_Time` },
  { id: 'dreaming', name: 'Dreaming of You', source: `${from}_vol_2/Komiku_-_Its_time_for_adventure_vol_2_-_08_Dreaming_of_you` },
  { id: 'something-to-save', name: 'Something to Save', source: `${from}_vol_2/Komiku_-_Its_time_for_adventure_vol_2_-_10_Something_to_save` },
  { id: 'tension', name: 'Tension', source: `${from}_vol_2/Komiku_-_Its_time_for_adventure_vol_2_-_12_Tension` },
  { id: 'big-village', name: 'The Big Village', source: `${from}/Komiku_-_Its_time_for_adventure_-_02_Le_Grand_Village` },
  { id: 'sunflowers', name: 'Sunflower Field', source: `${from}/Komiku_-_Its_time_for_adventure_-_03_Champ_de_tournesol` },
  { id: 'upside-down', name: 'The Upside Down World', source: `${from}_vol_4/Komiku_-_Its_time_for_adventure_vol_4_-_12_The_Upside_Down_World` },
].map((track) => ({ ...track, artist: 'Komiku', free: true, license: 'https://creativecommons.org/publicdomain/zero/1.0/', url: files[`./music/${track.id}.mp3`] }))

const LONGEST = 10 * 60 // seconds of a person's own music
const [QUIETEST, LOUDEST] = [32, 8] // dB below the voice, at both ends of the slider

/** How loud the loud parts are, in dB. */
export const level = (samples, rate) => percentile(loudness(samples, rate).sort((a, b) => a - b), 0.9)

/** Terry sets the music against the voice, so the same choice sounds the same with every microphone, and never covers it. */
export function gainFor(volume, voice, music) {
  if (!volume) return 0
  return 10 ** ((voice - music - QUIETEST + (QUIETEST - LOUDEST) * (volume / 100)) / 20)
}

/** Read a song ({ url, cut }) or a person's own file. Returns { sound, level }. `cut`: load only so many bytes. */
export async function openMusic(what, context) {
  const load = async ({ url, cut }) => {
    const answer = await fetch(url, cut ? { headers: { Range: `bytes=0-${cut - 1}` } } : {}).catch(() => null)
    if (!answer?.ok) throw new Error('This song did not load. Check your internet connection, or choose another one.')
    return answer.arrayBuffer()
  }
  const data = await (what instanceof Blob ? what.arrayBuffer() : load(what))
  let sound
  try {
    sound = await context.decodeAudioData(data)
  } catch {
    throw new Error('Terry can’t read this music. Try another song, or an MP3 or M4A of your own.')
  }
  if (sound.duration > LONGEST) throw new Error('Choose music of up to ten minutes.')
  return { sound, level: level(sound.getChannelData(0), sound.sampleRate) }
}

/** The voice with the music under it, for the finished video. The music starts again when it is shorter, and ends softly. */
export async function mix(voice, { sound, gain }) {
  const { length, sampleRate, duration } = voice
  const offline = new OfflineAudioContext(2, length, sampleRate)
  const music = new AudioBufferSourceNode(offline, { buffer: sound, loop: true })
  const volume = new GainNode(offline, { gain: 0 })
  music.connect(volume).connect(offline.destination)
  const fade = Math.min(1.5, duration / 4)
  volume.gain.setValueAtTime(0, 0)
  volume.gain.linearRampToValueAtTime(gain, fade / 2)
  volume.gain.setValueAtTime(gain, duration - fade)
  volume.gain.linearRampToValueAtTime(0, duration)
  const speaker = new AudioBufferSourceNode(offline, { buffer: voice })
  speaker.connect(offline.destination)
  speaker.start()
  music.start()
  const out = await offline.startRendering()
  // Both together can go over the limit and crackle.
  let peak = 0
  for (let c = 0; c < 2; c++) for (const s of out.getChannelData(c)) if (s > peak || -s > peak) peak = Math.abs(s)
  if (peak > 0.99) for (let c = 0; c < 2; c++) out.getChannelData(c).forEach((s, i, all) => (all[i] = (s * 0.99) / peak))
  return out
}
