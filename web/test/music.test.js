import { expect, it } from 'vitest'
import library from '../src/edit/music/library.json'
import { creditFor, GENRES, search, songs } from '../src/edit/library.js'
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

const all = songs(library)

it('lists only songs that may be used in any video', () => {
  expect(all.length).toBeGreaterThan(7000)
  expect(new Set(all.map((s) => s.id)).size).toBe(all.length)
  for (const { license, free } of all) expect(license).toMatch(free ? /\/publicdomain\/zero\// : /\/licenses\/by\/\d/)
})

it('finds songs by title, artist, genre and mood', () => {
  const names = (query) => search(all, query).map((s) => `${s.name} by ${s.artist}`)
  expect(names('chill out theme')[0]).toContain('Chill Out Theme')
  expect(names('TINY man atkinson')).toEqual(['Tiny Man by Greg Atkinson'])
  expect(names('doner')).toContain('Fetch for your Life by Demoiselle Döner')
  expect(names('calm piano').length).toBeGreaterThan(3)
  for (const genre of GENRES) expect(names(genre).length).toBeGreaterThan(100)
  expect(names('  ')).toEqual([])
  expect(names('qqqxyz')).toEqual([])
})

it('names the artist where the license asks for it', () => {
  const [song] = search(all, 'tiny man atkinson')
  expect(creditFor(song)).toBe('Music: “Tiny Man” by Greg Atkinson, https://freemusicarchive.org/music/Greg_Atkinson/Scissors_Paper_Stone/Tiny_Man_1131, CC BY (https://creativecommons.org/licenses/by/4.0/), shortened')
  expect(creditFor(search(all, 'chill out theme').find((s) => s.free))).toBe('')
})
