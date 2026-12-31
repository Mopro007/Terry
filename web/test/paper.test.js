import { describe, expect, it } from 'vitest'
import { mentions, paperScenes, withPaper } from '../src/edit/paper.js'

const say = (text, pace = 0.5) => text.split(' ').map((word, i) => ({ text: word, start: i * pace, end: i * pace + 0.4 }))
const page = { title: [], abstract: [] }
const scene = (start, end, extra) => ({ kind: 'steps', start, end, items: [{ at: 0.3 }, { at: 3 }], shapes: [], ...extra })

describe('mentions of the paper', () => {
  it('finds the paper and its title', () => {
    expect(mentions(say('Look at this new paper. It is great'))).toEqual([2])
    expect(mentions(say('It is called Attention Is All You Need today'), 'Attention Is All You Need: Transformers')).toEqual([1.5])
    expect(mentions(say('A recent study shows it'))).toEqual([1])
  })
  it('leaves out other uses of the words', () => {
    expect(mentions(say('They used a sheet of paper and we study the brain'))).toEqual([])
    expect(mentions(say('Pay attention to this'), 'Attention')).toEqual([])
  })
  it('does not come back too soon', () => {
    const words = [...say('the paper says that the paper is good'), { text: 'the', start: 30, end: 30.1 }, { text: 'paper', start: 30.2, end: 30.5 }]
    expect(mentions(words)).toEqual([0.5, 30.2])
  })
})

describe('the paper in the video', () => {
  const keep = [{ start: 0, end: 10 }, { start: 20, end: 40 }]
  it('follows the cuts and stays inside the video', () => {
    expect(paperScenes([{ at: 21 }, { at: 39 }, { at: 1, off: true }], keep, page).map((s) => [s.start, s.end])).toEqual([[10.8, 16.8], [24, 30]])
    expect(paperScenes([{ at: 1 }], keep, null)).toEqual([])
  })
  it('has priority over the animations', () => {
    const papers = paperScenes([{ at: 5.2 }], keep, page) // 5 to 11
    const out = withPaper([scene(0, 7), scene(6, 9), scene(10, 16), scene(18, 20)], papers)
    expect(out.map((s) => [s.kind, s.start, s.end])).toEqual([['steps', 0, 5], ['paper', 5, 11], ['steps', 11, 16], ['steps', 18, 20]])
    expect(out[2].items.map((i) => i.at)).toEqual([0.25, 2])
    expect(out.map((s) => s.follows)).toEqual([false, true, true, false])
  })
})
