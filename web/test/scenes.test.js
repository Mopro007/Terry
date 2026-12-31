import { describe, expect, it } from 'vitest'
import { fromEdited, toEdited } from '../src/edit/cuts.js'
import { anchor, onStage, transitions } from '../src/edit/scenes.js'

const keep = [{ start: 1, end: 6 }, { start: 7, end: 12 }, { start: 12.4, end: 15 }, { start: 18, end: 30 }]
const words = Array.from({ length: 30 }, (_, i) => ({ text: `w${i}`, start: i, end: i + 0.9 }))
const scene = (first, last, ...cues) => ({ kind: 'steps', title: 'T', first, last, items: cues.map((cue) => ({ label: 'a', cue })) })

describe('animations', () => {
  it('finds the way back from the edited video to the recording', () => {
    for (const time of [0, 3, 5, 9.99, 11, 20]) expect(toEdited(fromEdited(time, keep), keep)).toBeCloseTo(time)
    expect(fromEdited(999, keep)).toBe(30)
  })

  it('keeps a scene at its words when the cuts change', () => {
    const plan = anchor([scene(8, 11, 9)], words)
    const [cut] = onStage(plan, keep)
    const [whole] = onStage(plan, [{ start: 0, end: 30 }])
    expect([cut.start, whole.start]).toEqual([6, 8])
    expect([cut.items[0].at, whole.items[0].at]).toEqual([1, 1])
  })

  it('leaves out hidden scenes and scenes that were cut away, and shows every part in time', () => {
    const plan = anchor([scene(2, 5, 5), scene(15, 17, 16), scene(20, 24, 20)], words)
    const shown = onStage(plan, keep)
    expect(shown.map((s) => s.start)).toEqual([1, expect.closeTo(14.6)])
    expect(shown[0].items[0].at).toBeLessThan((shown[0].end - shown[0].start) * 0.66)
    expect(onStage([{ ...plan[0], off: true }], keep)).toEqual([])
  })

  it('goes from one scene to the next without a blink of the speaker', () => {
    const [a, b] = onStage(anchor([scene(19, 22, 19), scene(23, 27, 23)], words), keep)
    expect(a.end).toBe(b.start)
    expect([a.next, b.follows, b.next]).toEqual([true, true, false])
  })
})

describe('transitions', () => {
  it('puts one at every cut, at the time of the edited video', () => {
    const list = transitions(keep, 'flash')
    expect(list.map((t) => [t.at, t.part])).toEqual([[5, 1], [10, 2], [expect.closeTo(12.6), 3]])
    expect(transitions(keep, 'off')).toEqual([])
    expect(transitions(keep.slice(0, 1), 'auto')).toEqual([])
  })

  it('uses strong ones only after a long pause, and not too often', () => {
    expect(transitions(keep, 'auto').map((t) => t.kind)).toEqual(['zoom', 'smooth', 'slide'])
    const short = Array.from({ length: 5 }, (_, i) => ({ start: i * 3, end: i * 3 + 2 }))
    expect(transitions(short, 'auto').map((t) => t.kind)).toEqual(['zoom', 'smooth', 'slide', 'smooth'])
  })

  it('never lasts longer than the part it opens', () => {
    const [only] = transitions([{ start: 0, end: 2 }, { start: 3, end: 3.2 }], 'slide')
    expect(only.time).toBeCloseTo(0.16)
  })
})
