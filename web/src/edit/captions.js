/** Turn the words the phone heard into captions, spelled like the script. No browser APIs here. */
import { toEdited } from './cuts.js'

const plain = (word) => word.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '')

/** How alike two texts are, from 0 to 1. */
function alike(a, b) {
  if (!a || !b) return 0
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]))
    row = next
  }
  return 1 - row[b.length] / Math.max(a.length, b.length)
}

/** The longest list of equal words in both texts, in order, as pairs of positions. */
function anchors(heard, script) {
  const table = Array.from({ length: heard.length + 1 }, () => new Uint16Array(script.length + 1))
  for (let i = heard.length - 1; i >= 0; i--) {
    for (let j = script.length - 1; j >= 0; j--) {
      table[i][j] = heard[i] === script[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
    }
  }
  const pairs = []
  for (let i = 0, j = 0; i < heard.length && j < script.length; ) {
    if (heard[i] === script[j]) pairs.push([i++, j++])
    else if (table[i + 1][j] >= table[i][j + 1]) i++
    else j++
  }
  return pairs
}

/** Give each word of `texts` its share of the time, by its length. */
export function spread(texts, start, end) {
  const all = texts.reduce((sum, t) => sum + t.length + 1, 0)
  let at = start
  return texts.map((text) => {
    const from = at
    at += ((end - start) * (text.length + 1)) / all
    return { text, start: from, end: at }
  })
}

/** The share of the heard words that are also in the script, in the same order. */
export function overlap(words, script) {
  const heard = words.map((w) => plain(w.text)).filter(Boolean)
  if (!heard.length) return 0
  return anchors(heard, script.split(/\s+/).map(plain).filter(Boolean)).length / heard.length
}

/**
 * Keep the timing of the heard words [{ text, start, end }], and take the spelling from the script.
 * Words that are not in the script stay as heard. Script words that were not said are left out.
 */
export function spellLikeScript(words, script) {
  const heard = words.filter((w) => plain(w.text))
  if (!script || overlap(heard, script) < 0.4) return heard
  const wanted = script.split(/\s+/).filter((w) => plain(w))
  const out = []
  let i = 0
  let j = 0
  for (const [nextI, nextJ] of [...anchors(heard.map((w) => plain(w.text)), wanted.map(plain)), [heard.length, wanted.length]]) {
    const said = heard.slice(i, nextI)
    const meant = wanted.slice(j, nextJ)
    if (said.length) out.push(...(sameThing(said.map((w) => w.text), meant) ? spread(meant, said[0].start, said.at(-1).end) : said))
    if (nextI < heard.length) out.push({ ...heard[nextI], text: wanted[nextJ] })
    i = nextI + 1
    j = nextJ + 1
  }
  return out
}

/** Between two sure words: did the model mishear these script words, or did the person say something else? */
function sameThing(said, meant) {
  if (!meant.length) return false
  // "20" and "twenty" look different, but in the same short place they are the same.
  const number = [...said, ...meant].some((w) => /\d/.test(w))
  if (number && said.length <= 4 && meant.length <= 6) return true
  // One or two words in the place of one or two script words: a small model mishears names and short words such as "AI".
  if (said.length === meant.length && said.length <= 2) return true
  return alike(said.map(plain).join(''), meant.map(plain).join('')) >= 0.5
}

const LONGEST = 24 // characters, so a caption is at most two short lines
const MOST = 5 // words
const ENDS = /[.?!:;]["”’)]*$/

/** Short groups of words that show together: [{ words, start, end }]. */
export function group(words) {
  const out = []
  for (const word of words) {
    const last = out.at(-1)
    const before = last?.words.at(-1)
    const fits = last && last.words.length < MOST && last.words.reduce((n, w) => n + w.text.length + 1, 0) + word.text.length <= LONGEST
    if (fits && !ENDS.test(before.text) && word.start - before.end < 0.6) last.words.push(word)
    else out.push({ words: [word] })
  }
  // A sentence should not leave its last word alone on the screen.
  out.forEach(({ words: list }, i) => {
    const before = out[i - 1]?.words
    if (list.length === 1 && before?.length > 2 && !ENDS.test(before.at(-1).text) && list[0].start - before.at(-1).end < 0.6) list.unshift(before.pop())
  })
  return timed(out)
}

/** A caption stays until the next one, so the text does not blink, but not through a long pause. */
const timed = (list) =>
  list.map(({ words }, i) => {
    const { end } = words.at(-1)
    const next = list[i + 1]?.words[0].start ?? Infinity
    return { words, start: words[0].start, end: next - end < 0.8 ? next : end + 0.4 }
  })

/** The captions with the times of the edited video. */
export const onEdited = (list, keep) =>
  timed(list.filter((c) => c.words.length).map((c) => ({ words: c.words.map((w) => ({ ...w, start: toEdited(w.start, keep), end: toEdited(w.end, keep) })) })))

/** Change the text of one caption. The new words share its time. */
export function rewrite(caption, text) {
  const texts = text.split(/\s+/).filter(Boolean)
  const { words } = caption
  if (texts.length === words.length) return { ...caption, words: words.map((w, i) => ({ ...w, text: texts[i] })) }
  return { ...caption, words: spread(texts, words[0]?.start ?? caption.start, words.at(-1)?.end ?? caption.end) }
}

export const textOf = (caption) => caption.words.map((w) => w.text).join(' ')
