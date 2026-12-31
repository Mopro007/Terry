/** Find the speech in a recording, and move between the old and the new timeline. No browser APIs here. */

/** `gap`: a pause longer than this many seconds is cut. `pad`: the quiet kept on each side, so no word loses its start or end. */
export const PACES = {
  gentle: { gap: 0.8, pad: 0.2 },
  normal: { gap: 0.5, pad: 0.13 },
  tight: { gap: 0.3, pad: 0.08 },
}
const FRAME = 0.02
const SHORTEST_SOUND = 0.08 // anything shorter is a click, not a word
const CLEAR = 12 // dB between voice and room. With less, a cut could remove words.

export const percentile = (sorted, share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]

/** The loudness of each 20 ms, in dB. */
export function loudness(samples, rate) {
  const size = Math.round(rate * FRAME)
  const levels = []
  for (let from = 0; from < samples.length; from += size) {
    const to = Math.min(samples.length, from + size)
    let sum = 0
    for (let i = from; i < to; i++) sum += samples[i] ** 2
    levels.push(10 * Math.log10(sum / (to - from) + 1e-10))
  }
  return levels
}

/**
 * The parts of the recording to keep, as [{ start, end }] in seconds.
 * The limit between voice and silence comes from the recording itself, so it works in a quiet room and in a loud one.
 */
export function findSpeech(samples, rate, pace) {
  const length = samples.length / rate
  const whole = [{ start: 0, end: length }]
  if (!pace || !samples.length) return whole
  const levels = loudness(samples, rate)
  const sorted = [...levels].sort((a, b) => a - b)
  const voice = percentile(sorted, 0.9)
  const room = Math.max(percentile(sorted, 0.05), voice - 50)
  if (voice - room < CLEAR) return whole
  const limit = room + (voice - room) * 0.35

  const sounds = []
  levels.forEach((level, i) => {
    if (level < limit) return
    const start = i * FRAME
    const last = sounds.at(-1)
    if (last && start - last.end < FRAME / 2) last.end = start + FRAME
    else sounds.push({ start, end: start + FRAME })
  })

  const keep = []
  for (const sound of joined(sounds, 0.1).filter((s) => s.end - s.start >= SHORTEST_SOUND)) {
    const last = keep.at(-1)
    if (last && sound.start - last.end <= pace.gap) last.end = sound.end
    else keep.push({ ...sound })
  }
  if (!keep.length) return whole
  return joined(keep.map(({ start, end }) => ({ start: Math.max(0, start - pace.pad), end: Math.min(length, end + pace.pad) })), 0)
}

function joined(parts, distance) {
  const out = []
  for (const part of parts) {
    const last = out.at(-1)
    if (last && part.start - last.end <= distance) last.end = Math.max(last.end, part.end)
    else out.push({ ...part })
  }
  return out
}

export const total = (keep) => keep.reduce((sum, { start, end }) => sum + end - start, 0)

/** Where a moment of the recording lands in the edited video. A moment inside a cut lands on the cut. */
export function toEdited(time, keep) {
  let before = 0
  for (const { start, end } of keep) {
    if (time < start) return before
    if (time < end) return before + time - start
    before += end - start
  }
  return before
}

/** The other way: the moment of the recording that the edited video shows at `time`. */
export function fromEdited(time, keep) {
  let left = Math.max(0, time)
  for (const { start, end } of keep) {
    if (left < end - start) return start + left
    left -= end - start
  }
  return keep.at(-1)?.end ?? 0
}

/** Pieces short enough for the speech model, split in the pauses where possible. */
export function pieces(keep, longest = 28) {
  const out = []
  for (const part of keep) {
    const last = out.at(-1)
    if (last && part.end - last.start <= longest) {
      last.end = part.end
      continue
    }
    for (let start = part.start; start < part.end; start += longest) out.push({ start, end: Math.min(part.end, start + longest) })
  }
  return out
}
