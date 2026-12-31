import { expect, it } from 'vitest'
import { gainFor, level, TRACKS } from '../src/edit/music.js'

const tone = (size) => Float32Array.from({ length: 44100 }, (_, i) => size * Math.sin(i / 10))
const db = (gain) => 20 * Math.log10(gain)

it('keeps the music below the voice at every volume', () => {
  const [voice, music] = [level(tone(0.1), 44100), level(tone(0.8), 44100)]
  expect(gainFor(0, voice, music)).toBe(0)
  expect(music + db(gainFor(100, voice, music))).toBeCloseTo(voice - 8)
  expect(music + db(gainFor(50, voice, music))).toBeCloseTo(voice - 20)
})

it('has a file and a source for every track', () => {
  for (const { url, source } of TRACKS) {
    expect(url).toMatch(/\.mp3/)
    expect(source).toMatch(/^https:\/\/freemusicarchive\.org\//)
  }
})
