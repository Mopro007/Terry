/** Show the paper when the video speaks of it: when, and how its page moves and gets its yellow marks. */
import { ease } from './draw.js'
import { fromEdited, toEdited, total } from './cuts.js'

const LENGTH = 6 // seconds on the screen
const APART = 20 // seconds from one showing to the next, so a repeated word doesn't bring it back at once
const SHORTEST = 1.6 // what is left of an animation next to the paper must still be readable

const plain = (word) => word.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const NAMES = new Set(['paper', 'preprint', 'study', 'article', 'manuscript'])
// "The paper" is this paper. "To study" and "a sheet of paper" are not.
const POINTERS = new Set(['this', 'the', 'that', 'a', 'an', 'new', 'recent', 'their', 'our', 'latest', 'published', 'arxiv', 'research'])
const small = (word) => word.length < 3 || ['the', 'and', 'for', 'with', 'from'].includes(word)

/** The moments of the recording at which the speaker mentions the paper or says its title. */
export function mentions(words, title = '') {
  const said = words.map((w) => plain(w.text))
  const name = title.split(/[:–—]/)[0].split(/\s+/).map(plain).filter(Boolean)
  const wanted = name.slice(0, 4)
  // A short title such as "Attention" is also a normal word.
  const useTitle = wanted.filter((w) => !small(w)).length >= 2
  const out = []
  said.forEach((word, i) => {
    const named = NAMES.has(word) && said.slice(Math.max(0, i - 3), i).some((w) => POINTERS.has(w)) && !['of', 'to', 'we', 'they', 'i'].includes(said[i - 1])
    const titled = useTitle && wanted.every((w, n) => said[i + n] === w)
    if ((named || titled) && words[i].start - (out.at(-1) ?? -Infinity) >= APART) out.push(words[i].start)
  })
  return out
}

/** The showings on the clock of the edited video. `shots`: [{ at, off }] on the clock of the recording. */
export function paperScenes(shots, keep, page) {
  if (!page || !keep.length) return []
  const length = total(keep)
  const out = []
  for (const { at, off } of [...shots].sort((a, b) => a.at - b.at)) {
    if (off) continue
    const start = Math.max(0, Math.min(toEdited(at, keep) - 0.2, length - LENGTH))
    if (out.length && start < out.at(-1).end) continue
    out.push({ kind: 'paper', title: 'The paper', page, start, end: Math.min(length, start + LENGTH), items: [], shapes: [], follows: false, next: false })
  }
  return out
}

/** Put the paper between the animations. Where both want the screen, the paper wins and the animation keeps its longer side. */
export function withPaper(scenes, papers) {
  let rest = scenes
  for (const { start, end } of papers) {
    rest = rest.flatMap((scene) => {
      if (scene.end <= start || scene.start >= end) return [scene]
      const [before, after] = [start - scene.start, scene.end - end]
      if (Math.max(before, after) < SHORTEST) return []
      if (before >= after) return [{ ...scene, end: start }]
      const later = (part) => ({ ...part, at: Math.max(0.25, part.at - (end - scene.start)) })
      return [{ ...scene, start: end, items: scene.items.map(later), shapes: scene.shapes.map(later) }]
    })
  }
  const all = [...rest, ...papers].map((s) => ({ ...s })).sort((a, b) => a.start - b.start)
  all.forEach((scene, i) => {
    const next = all[i + 1]
    scene.next = Boolean(next && next.start - scene.end < 0.8)
    if (scene.next) scene.end = next.start
    scene.follows = Boolean(all[i - 1]?.next)
  })
  return all
}

/** A new showing at this moment of the edited video. */
export const shotAt = (time, keep) => ({ at: fromEdited(time, keep) })

const around = (boxes) => {
  const left = Math.min(...boxes.map(([x]) => x))
  const top = Math.min(...boxes.map(([, y]) => y))
  return { left, top, right: Math.max(...boxes.map(([x, , w]) => x + w)), bottom: Math.max(...boxes.map(([, y, , h]) => y + h)) }
}

/** The part of the page to look at, in pixels of the picture, with the shape of `card`. */
function view({ width, height }, card, boxes) {
  const box = boxes.length ? around(boxes) : { left: 0.05, right: 0.95, top: 0.03, bottom: 0.4 }
  const shape = card.w / card.h
  const w = Math.min(width, Math.max((box.right - box.left) * width * 1.1, (box.bottom - box.top) * height * 1.14 * shape, width * 0.5))
  const h = w / shape
  const x = Math.max(0, Math.min(width - w, ((box.left + box.right) / 2) * width - w / 2))
  // The page may end above the card's lower edge. The rest stays white.
  const y = Math.max(0, ((box.top + box.bottom) / 2) * height - h / 2)
  return { x, y, w, h }
}
const between = (a, b, share) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + (b[k] - a[k]) * share]))
const smooth = (n) => {
  const x = Math.max(0, Math.min(1, n))
  return x * x * (3 - 2 * x)
}

/** Mark lines one after the other, as a hand with a marker would. */
function mark(pen, boxes, share, { width, height }) {
  let left = boxes.reduce((sum, [, , w]) => sum + w, 0) * share
  for (const [x, y, w, h] of boxes) {
    if (left <= 0) return
    pen.fillRect((x - 0.004) * width, y * height, (Math.min(w, left) + 0.008) * width, h * height)
    left -= w
  }
}

/** One moment of a showing: the title, then the abstract, then both. */
export function drawPaper(pen, { page }, time, area) {
  const edge = Math.min(area.w, area.h) * 0.05
  const card = { x: area.x + edge, y: area.y + edge, w: area.w - 2 * edge, h: area.h - 2 * edge }
  const { title, abstract } = page
  const [first, second, both] = [title.length ? title : abstract, abstract.length ? abstract : title, [...title, ...abstract]].map((boxes) => view(page, card, boxes))
  const look = between(between(first, second, smooth((time - 1.6) / 0.7)), both, smooth((time - 4.1) / 0.8))
  const come = ease(time / 0.45)

  pen.save()
  pen.globalAlpha *= come
  pen.translate(0, (1 - come) * area.h * 0.08)
  pen.shadowColor = 'rgb(0 0 0 / .35)'
  pen.shadowBlur = edge * 0.7
  pen.shadowOffsetY = edge * 0.2
  pen.fillStyle = '#fff'
  pen.fillRect(card.x, card.y, card.w, card.h)
  pen.shadowColor = 'transparent'
  pen.beginPath()
  pen.rect(card.x, card.y, card.w, card.h)
  pen.clip()
  pen.translate(card.x, card.y)
  pen.scale(card.w / look.w, card.w / look.w)
  pen.translate(-look.x, -look.y)
  pen.imageSmoothingQuality = 'high'
  pen.drawImage(page.image, 0, 0, page.width, page.height)
  // Multiply keeps the letters black under the yellow.
  pen.globalCompositeOperation = 'multiply'
  pen.fillStyle = '#ffe13d'
  mark(pen, title, smooth((time - 0.5) / 0.9), page)
  mark(pen, abstract, Math.max(0, Math.min(1, (time - 2.2) / 1.7)), page)
  pen.restore()
}

/** Turn the server's answer into something to draw. Without a PDF, set the title and abstract on a plain page. */
export async function openPage({ picture, ...paper }) {
  if (!picture) return typeset(paper)
  const image = new Image()
  image.src = picture.image
  await image.decode()
  return { ...picture, image, real: true }
}

function typeset({ title, authors, abstract, source }) {
  const [width, height, margin] = [1400, 1812, 170]
  const image = Object.assign(document.createElement('canvas'), { width, height })
  const pen = image.getContext('2d')
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, width, height)
  pen.fillStyle = '#111'
  pen.textBaseline = 'middle'
  let y = 170
  const write = (text, font, line, { center, most = 99 } = {}) => {
    pen.font = `${font} "Times New Roman", Tinos, serif`
    const rows = ['']
    for (const word of text.split(/\s+/)) {
      const longer = `${rows.at(-1)} ${word}`.trim()
      if (pen.measureText(longer).width <= width - 2 * margin) rows[rows.length - 1] = longer
      else rows.push(word)
    }
    return rows.slice(0, most).map((row) => {
      const w = pen.measureText(row).width
      const x = center ? (width - w) / 2 : margin
      pen.fillText(row, x, y + line / 2)
      const box = [x / width, (y + line * 0.08) / height, w / width, (line * 0.84) / height]
      y += line
      return box
    })
  }
  const marked = { title: write(title, '700 54px', 68, { center: true }) }
  y += 34
  write(authors.length > 6 ? `${authors.slice(0, 6).join(', ')} and others` : authors.join(', '), '400 32px', 44, { center: true })
  y += 60
  write('Abstract', '700 36px', 50, { center: true })
  y += 14
  marked.abstract = write(abstract, '400 32px', 45, { most: 26 })
  y += 50
  write(source, '400 28px', 40, { center: true })
  return { ...marked, image, width, height, real: false }
}
