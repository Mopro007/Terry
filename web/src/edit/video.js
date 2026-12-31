/** Read a recording and write the edited one, on this device. */
import {
  ALL_FORMATS, AudioBufferSink, AudioBufferSource, BlobSource, BufferTarget, canEncodeAudio, canEncodeVideo, CanvasSource,
  Input, Mp4OutputFormat, Output, Quality, VideoSampleSink, WebMOutputFormat,
} from 'mediabunny'
import { Composer } from './compose.js'
import { pieces, toEdited, total } from './cuts.js'
import { loadFonts } from './draw.js'
import { mix } from './music.js'

export const canEdit = () => 'VideoEncoder' in window && 'AudioEncoder' in window && 'AudioDecoder' in window

const VIDEO = new Quality({ bitrate: 10_000_000 })
const AUDIO = new Quality({ bitrate: 160_000 })
const LONGEST = 5 * 60 + 1 // seconds. The whole sound has to fit in the phone's memory.
const FADE = 0.006 // seconds, so that a cut does not click

const open = (file) => new Input({ formats: ALL_FORMATS, source: new BlobSource(file) })

/** All sound of the recording, on the same clock as its pictures. */
export async function readSound(file) {
  const input = open(file)
  try {
    const track = await input.getPrimaryAudioTrack()
    if (!track) throw new Error('This video has no sound.')
    if (!(await track.canDecode())) throw new Error('This browser can’t read the sound of this video.')
    const length = await input.computeDuration()
    if (length > LONGEST) throw new Error('Terry edits videos of up to five minutes.')
    let sound
    for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers()) {
      sound ??= new AudioBuffer({ length: Math.ceil(length * buffer.sampleRate), numberOfChannels: Math.min(2, buffer.numberOfChannels), sampleRate: buffer.sampleRate })
      const at = Math.round(timestamp * sound.sampleRate)
      for (let c = 0; c < sound.numberOfChannels; c++) {
        const samples = buffer.getChannelData(c)
        if (at < sound.length) sound.copyToChannel(at < 0 ? samples.subarray(-at) : samples, c, Math.max(0, at))
      }
    }
    if (!sound) throw new Error('This video has no sound.')
    return sound
  } finally {
    input.dispose()
  }
}

/** The words of the recording with their times. */
export async function listen(sound, keep, onStep, signal) {
  const offline = new OfflineAudioContext(1, Math.ceil(sound.duration * 16000), 16000)
  const source = new AudioBufferSourceNode(offline, { buffer: sound })
  source.connect(offline.destination)
  source.start()
  const samples = (await offline.startRendering()).getChannelData(0)
  signal.throwIfAborted()
  const parts = pieces(keep).map(({ start, end }) => ({ start, samples: samples.slice(start * 16000, end * 16000) }))

  const worker = new Worker(new URL('./listen.worker.js', import.meta.url), { type: 'module' })
  try {
    return await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      worker.onerror = () => reject(new Error('The speech model did not start.'))
      worker.onmessage = ({ data }) => {
        if (data.words) resolve(data.words)
        else if (data.error) reject(new Error(data.error))
        else onStep(data)
      }
      worker.postMessage({ parts }, parts.map((p) => p.samples.buffer))
    })
  } finally {
    worker.terminate() // gives the memory back before the video is written
  }
}

/** Draw the caption that belongs to this moment of the edited video. */
export function drawCaption(pen, width, height, captions, time, place) {
  const caption = captions.find((c) => time >= c.start && time < c.end)
  if (!caption) return
  const size = Math.round(Math.min(width, height * 0.6) * 0.074)
  pen.font = `700 ${size}px "Instrument Sans Variable", sans-serif`
  pen.textBaseline = 'middle'
  pen.lineJoin = 'round'
  pen.lineWidth = size * 0.2
  pen.strokeStyle = 'rgb(0 0 0 / .85)'
  const space = pen.measureText(' ').width * 1.3 // the outline takes some of it
  const lines = []
  for (const word of caption.words) {
    const wide = pen.measureText(word.text).width
    const line = lines.at(-1)
    if (line && line.width + space + wide <= width * 0.84) {
      line.items.push({ word, x: line.width + space })
      line.width += space + wide
    } else lines.push({ items: [{ word, x: 0 }], width: wide })
  }
  const now = caption.words.findLast((w) => time >= w.start)
  lines.forEach((line, i) => {
    const y = height * (place === 'middle' ? 0.52 : 0.7) + (i - (lines.length - 1) / 2) * size * 1.2
    const left = (width - line.width) / 2
    line.items.forEach(({ word, x }) => pen.strokeText(word.text, left + x, y))
    line.items.forEach(({ word, x }) => {
      pen.fillStyle = word === now ? '#ffd54a' : '#fff'
      pen.fillText(word.text, left + x, y)
    })
  })
}

/** The kept sound, one part after the other, with tiny fades at the cuts. */
function cutSound(sound, keep) {
  const { sampleRate: rate, numberOfChannels } = sound
  const parts = keep.map(({ start, end }) => [Math.round(start * rate), Math.min(sound.length, Math.round(end * rate))])
  const out = new AudioBuffer({ length: parts.reduce((n, [a, b]) => n + b - a, 0), numberOfChannels, sampleRate: rate })
  const fade = Math.round(FADE * rate)
  for (let c = 0; c < numberOfChannels; c++) {
    const from = sound.getChannelData(c)
    const to = out.getChannelData(c)
    let at = 0
    for (const [a, b] of parts) {
      to.set(from.subarray(a, b), at)
      const size = b - a
      for (let i = 0; i < Math.min(fade, size / 2); i++) {
        to[at + i] *= i / fade
        to[at + size - 1 - i] *= i / fade
      }
      at += size
    }
  }
  return out
}

function slice(sound, from, to) {
  const part = new AudioBuffer({ length: to - from, numberOfChannels: sound.numberOfChannels, sampleRate: sound.sampleRate })
  for (let c = 0; c < sound.numberOfChannels; c++) part.copyToChannel(sound.getChannelData(c).subarray(from, to), c)
  return part
}

/** MP4 for the apps you post to. WebM only where a browser can't write MP4 with sound. */
async function pickOutput(width, height, sound) {
  const audio = { numberOfChannels: sound.numberOfChannels, sampleRate: sound.sampleRate, quality: AUDIO }
  const video = { width, height, quality: VIDEO }
  if ((await canEncodeVideo('avc', video)) && (await canEncodeAudio('aac', audio))) return { format: new Mp4OutputFormat({ fastStart: 'in-memory' }), video: 'avc', audio: 'aac', type: 'video/mp4' }
  if ((await canEncodeVideo('vp9', video)) && (await canEncodeAudio('opus', audio))) return { format: new WebMOutputFormat(), video: 'vp9', audio: 'opus', type: 'video/webm' }
  throw new Error('This browser can’t write videos.')
}

/**
 * Write the edited video: only the parts in `keep`, with the captions drawn on the picture.
 * `look`: { scenes, joints, style, layout }, the animations and transitions.
 * `music`: { sound, gain }, or nothing.
 */
export async function makeVideo({ file, sound, keep, captions, place, look, music, onShare, signal }) {
  await loadFonts().catch(() => {}) // a missing font is no reason to lose the video
  const input = open(file)
  let output
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track || !(await track.canDecode())) throw new Error('This browser can’t read the picture of this video.')
    const [wide, high] = [await track.getDisplayWidth(), await track.getDisplayHeight()]
    const scale = Math.min(1, 1080 / Math.min(wide, high)) // a 4K video from the camera app becomes full HD
    const [width, height] = [wide, high].map((n) => Math.round((n * scale) / 2) * 2) // even numbers, as H.264 needs
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const pen = canvas.getContext('2d', { alpha: false })

    const composer = look.scenes.length || look.joints.length ? new Composer(width, height) : null

    const speech = cutSound(sound, keep)
    const audio = music?.gain ? await mix(speech, music) : speech
    signal.throwIfAborted()
    const kind = await pickOutput(width, height, audio)
    output = new Output({ format: kind.format, target: new BufferTarget() })
    const pictures = new CanvasSource(canvas, { codec: kind.video, quality: VIDEO })
    const voice = new AudioBufferSource({ codec: kind.audio, quality: AUDIO })
    output.addVideoTrack(pictures)
    output.addAudioTrack(voice)
    await output.start()

    let heard = 0
    /** Keep the sound a little ahead of the picture, so neither waits in memory. */
    const addSound = async (until) => {
      while (heard < audio.length && heard < until * audio.sampleRate) {
        const to = Math.min(audio.length, heard + audio.sampleRate)
        await voice.add(slice(audio, heard, to))
        heard = to
      }
    }

    const length = total(keep)
    const last = keep.at(-1).end
    let previous = -1
    let part = 0
    for await (const sample of new VideoSampleSink(track).samples(0, last)) {
      try {
        signal.throwIfAborted()
        const { timestamp, duration } = sample
        while (part < keep.length && timestamp >= keep[part].end) part++
        if (part === keep.length) break
        if (timestamp < keep[part].start) continue
        const time = previous < 0 ? 0 : toEdited(timestamp, keep)
        if (time <= previous) continue
        if (composer) {
          composer.see((sheet) => sample.draw(sheet, 0, 0, width, height), part)
          composer.draw(pen, look, time)
        } else sample.draw(pen, 0, 0, width, height)
        drawCaption(pen, width, height, captions, time, place)
        await addSound(time + 1)
        await pictures.add(time, Math.min(duration || 1 / 30, Math.max(0.001, length - time)))
        previous = time
        onShare(time / length)
      } finally {
        sample.close()
      }
    }
    if (previous < 0) throw new Error('No picture was found in this video.')
    await addSound(Infinity)
    await output.finalize()
    return new Blob([output.target.buffer], { type: kind.type })
  } catch (error) {
    if (output && output.state !== 'finalized') await output.cancel().catch(() => {})
    throw error
  } finally {
    input.dispose()
  }
}
