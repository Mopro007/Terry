import { describe, expect, it } from 'vitest'
import { group, onEdited, overlap, rewrite, spellLikeScript, textOf } from '../src/edit/captions.js'
import { findSpeech, PACES, pieces, toEdited, total } from '../src/edit/cuts.js'

const RATE = 16000
/** Sound made of [seconds, loudness] parts. */
function sound(...parts) {
  const out = []
  let seed = 1
  for (const [length, level] of parts) {
    for (let i = 0; i < length * RATE; i++) {
      seed = (seed * 16807) % 2147483647
      out.push((seed / 2147483647 - 0.5) * 2 * level)
    }
  }
  return Float32Array.from(out)
}
const VOICE = 0.3
const ROOM = 0.002
const said = (text, step = 0.4) => text.split(' ').map((t, i) => ({ text: t, start: i * step, end: (i + 1) * step - 0.05 }))
const read = (words) => words.map((w) => w.text).join(' ')

describe('cutting silences', () => {
  it('cuts the start, the end and long pauses, and keeps a little quiet around the words', () => {
    const keep = findSpeech(sound([2, ROOM], [1, VOICE], [1.5, ROOM], [2, VOICE], [3, ROOM]), RATE, PACES.normal)
    expect(keep).toHaveLength(2)
    expect(keep[0].start).toBeCloseTo(1.87, 1)
    expect(keep[0].end).toBeCloseTo(3.13, 1)
    expect(keep[1].start).toBeCloseTo(4.37, 1)
    expect(keep[1].end).toBeCloseTo(6.63, 1)
  })
  it('keeps short pauses, and cuts more when the pace is tighter', () => {
    const audio = sound([1, VOICE], [0.4, ROOM], [1, VOICE], [0.7, ROOM], [1, VOICE])
    expect(findSpeech(audio, RATE, PACES.gentle)).toHaveLength(1)
    expect(findSpeech(audio, RATE, PACES.normal)).toHaveLength(2)
    expect(findSpeech(audio, RATE, PACES.tight)).toHaveLength(3)
  })
  it('works in a noisy room', () => {
    expect(findSpeech(sound([1, VOICE], [1, 0.03], [1, VOICE]), RATE, PACES.normal)).toHaveLength(2)
  })
  it('cuts nothing when the voice does not stand out, when all is quiet, or when cutting is off', () => {
    for (const audio of [sound([3, VOICE]), sound([3, 0])]) expect(total(findSpeech(audio, RATE, PACES.tight))).toBeCloseTo(3)
    expect(total(findSpeech(sound([1, VOICE], [3, ROOM]), RATE, null))).toBeCloseTo(4)
  })
  it('ignores a click in a pause', () => {
    expect(findSpeech(sound([1, VOICE], [1, ROOM], [0.04, VOICE], [1, ROOM], [1, VOICE]), RATE, PACES.normal)).toHaveLength(2)
  })
  it('moves times to the edited video', () => {
    const keep = [{ start: 1, end: 3 }, { start: 5, end: 6 }]
    expect([0, 2, 4, 5.5, 9].map((t) => toEdited(t, keep))).toEqual([0, 1, 2, 2.5, 3])
  })
  it('makes pieces for the speech model that cover all speech', () => {
    const list = pieces([{ start: 0, end: 10 }, { start: 11, end: 20 }, { start: 22, end: 35 }, { start: 40, end: 100 }])
    expect(list.every((p) => p.end - p.start <= 28)).toBe(true)
    expect(list.slice(0, 2)).toEqual([{ start: 0, end: 20 }, { start: 22, end: 35 }])
    expect(list.at(-1).end).toBe(100)
  })
})

describe('captions', () => {
  it('takes the spelling and punctuation from the script, and the time from the voice', () => {
    const words = spellLikeScript(said('your brain runs on 20 watts neuro science is early'), 'Your brain runs on twenty watts. Neuroscience is early.')
    expect(read(words)).toBe('Your brain runs on twenty watts. Neuroscience is early.')
    expect(words[6].text).toBe('Neuroscience')
    expect(words[6].start).toBeCloseTo(2.4)
    expect(words[6].end).toBeCloseTo(3.15)
  })
  it('keeps what was really said: extra words stay, skipped words are left out', () => {
    const script = 'The next big leap in AI may already be inside your head.'
    expect(read(spellLikeScript(said('the next big leap honestly in ai may be inside your head'), script))).toBe('The next big leap honestly in AI may be inside your head.')
    expect(read(spellLikeScript(said('the next the next big leap in ai'), script)).toLowerCase()).toBe('the next the next big leap in ai')
  })
  it('corrects a short word that the model misheard', () => {
    expect(read(spellLikeScript(said('one of the biggest high data centers'), 'One of the biggest AI data centers.'))).toBe('One of the biggest AI data centers.')
  })
  it('does not force a script on another video', () => {
    const words = said('a completely different talk about cooking rice')
    expect(spellLikeScript(words, 'Two million homes. That is how much electricity it uses.')).toEqual(words)
    expect(overlap(words, 'about cooking')).toBeLessThan(0.4)
  })
  it('groups words into short captions that end with the sentence and do not blink', () => {
    const list = group(said('Two million homes. That is how much electricity one center will use.'))
    expect(textOf(list[0])).toBe('Two million homes.')
    expect(list.every((c) => textOf(c).length <= 24)).toBe(true)
    expect(list[0].end).toBe(list[1].start)
  })
  it('does not leave the last word of a sentence alone', () => {
    expect(group(said('centers being built will use. Your brain')).map(textOf)).toEqual(['centers being built', 'will use.', 'Your brain'])
  })
  it('hides a caption in a long pause', () => {
    const [first] = group([{ text: 'One', start: 0, end: 0.5 }, { text: 'two', start: 5, end: 5.5 }])
    expect(first.end).toBeCloseTo(0.9)
  })
  it('moves captions to the edited video without a blink at the cut', () => {
    const list = onEdited(group([{ text: 'One.', start: 1, end: 1.5 }, { text: 'Two.', start: 5, end: 5.5 }]), [{ start: 1, end: 1.6 }, { start: 4.9, end: 5.6 }])
    expect(list[0].start).toBe(0)
    expect(list[1].start).toBeCloseTo(0.7)
    expect(list[0].end).toBe(list[1].start)
  })
  it('lets the person rewrite a caption', () => {
    const [caption] = group(said('kings fisher bird'))
    const fixed = rewrite(caption, 'kingfisher bird')
    expect(textOf(fixed)).toBe('kingfisher bird')
    expect(fixed.words.at(-1).end).toBeCloseTo(caption.words.at(-1).end)
    expect(rewrite(caption, '  ').words).toEqual([])
  })
})
