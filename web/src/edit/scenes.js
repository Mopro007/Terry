/** When each animation and transition happens. No browser APIs here. */
import { toEdited } from './cuts.js'

const SHORTEST = 1.2 // seconds. A scene that lost more than this to the cuts can't be read.
const TOUCHING = 0.8 // two scenes closer than this follow each other without going back to the speaker

/** Tie a new plan to the recording, not to the edited video, so the scenes stay right when the cuts change. */
export const anchor = (plan, words) =>
  plan.map(({ first, last, items = [], shapes = [], ...scene }) => {
    const at = ({ cue, ...part }) => ({ ...part, from: words[cue].start })
    return { ...scene, start: words[first].start, end: words[last].end, items: items.map(at), shapes: shapes.map(at) }
  })

/** The scenes on the clock of the edited video. `at`: seconds from the start of the scene until a part appears. */
export function onStage(scenes, keep) {
  const out = []
  for (const scene of scenes) {
    if (scene.off) continue
    const start = toEdited(scene.start, keep)
    const end = toEdited(scene.end, keep) + 0.3
    if (end - start < SHORTEST) continue
    // The title comes first, and the last part needs some time on the screen.
    const at = (part, i) => ({ ...part, at: Math.max(0.25 + i * 0.08, Math.min(toEdited(part.from, keep) - start, (end - start) * 0.65)) })
    const before = out.at(-1)
    if (before && start - before.end < TOUCHING) Object.assign(before, { end: start, next: true })
    out.push({ ...scene, start, end, items: scene.items.map(at), shapes: scene.shapes.map(at), follows: Boolean(before?.next), next: false })
  }
  return out
}

export const TRANSITIONS = { auto: 'Automatic', smooth: 'Smooth', zoom: 'Zoom', slide: 'Slide', flash: 'Flash' }
const TIME = { smooth: 0.3, zoom: 0.4, slide: 0.4, flash: 0.35 }
const CALM = 4 // seconds between two strong transitions, because one at every cut is tiring

/** One transition for each cut: [{ at, part, kind, time }]. `part` is the piece of the recording that starts there. */
export function transitions(keep, choice) {
  if (!choice || choice === 'off') return []
  const out = []
  let at = 0
  let strong = -Infinity
  let turn = 0
  for (let part = 1; part < keep.length; part++) {
    at += keep[part - 1].end - keep[part - 1].start
    let kind = choice
    if (choice === 'auto') {
      // A long pause is mostly a new thought. A short one only needs its jump hidden.
      const thought = keep[part].start - keep[part - 1].end > 0.6 && at - strong >= CALM
      kind = thought ? ['zoom', 'slide'][turn++ % 2] : 'smooth'
      if (thought) strong = at
    }
    // Never longer than the piece it opens.
    out.push({ at, part, kind, time: Math.min(TIME[kind], (keep[part].end - keep[part].start) * 0.8) })
  }
  return out
}
