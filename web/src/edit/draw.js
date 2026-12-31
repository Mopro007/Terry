/** Draw the animated scenes on a canvas. Everything is measured in `u`, so it looks the same at every size. */
import { ICONS } from './icons.js'

const SANS = '"Instrument Sans Variable", system-ui, sans-serif'
const HAND = '"Caveat Variable", "Bradley Hand", cursive'
const MONO = 'ui-monospace, Menlo, "Roboto Mono", Consolas, monospace'

/** `rough`: how unsteady the hand is. `big`: makes up for fonts that look small. */
export const STYLES = {
  blueprint: { name: 'Blueprint', back: '#0d3b70', ink: '#eaf3ff', soft: '#9dc1ea', accent: '#ffd45c', font: MONO, weight: 600, big: 0.84, line: 0.55, rough: 0, caps: true },
  chalk: { name: 'Chalkboard', back: '#22372f', ink: '#f6f3e8', soft: '#b9c9bd', accent: '#ffd76a', font: HAND, weight: 700, big: 1.28, line: 0.85, rough: 0.5 },
  neon: { name: 'Neon', back: '#0b0716', ink: '#c9f6ff', soft: '#8d86c9', accent: '#ff4fb0', font: SANS, weight: 600, big: 1, line: 0.7, rough: 0, glow: 2.2 },
  notebook: { name: 'Notebook', back: '#fcf9f0', ink: '#22304f', soft: '#6d7690', accent: '#d9481f', font: HAND, weight: 700, big: 1.28, line: 0.75, rough: 0.4 },
  clean: { name: 'Clean', back: '#f3f4f6', ink: '#16181d', soft: '#5d6370', accent: '#2563eb', font: SANS, weight: 650, big: 1, line: 0.7, rough: 0, solid: true },
}

const clamp = (n, low = 0, high = 1) => Math.max(low, Math.min(high, n))
export const ease = (n) => 1 - (1 - clamp(n)) ** 3
const spring = (n) => (n <= 0 ? 0 : n >= 1 ? 1 : 1 - Math.cos(n * Math.PI * 2.2) * Math.exp(-5 * n))
/** Always the same "random" number for the same input, so a line does not tremble from frame to frame. */
const noise = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return (x - Math.floor(x)) * 2 - 1
}
const paths = {}
const icon = (name) => (paths[name] ??= new Path2D(ICONS[name]))
const has = (name) => Boolean(ICONS[name])

export function number(n) {
  if (Math.abs(n) >= 1e6) return new Intl.NumberFormat('en-US', { notation: 'compact', compactDisplay: 'long', maximumFractionDigits: 1 }).format(n)
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: Math.abs(n) < 10 ? 2 : Math.abs(n) < 100 ? 1 : 0 }).format(n)
}
/** Count up in round steps, with as many decimals as the end needs. */
const counting = (value, share) => {
  const digits = Number.isInteger(value) ? 0 : 2
  return number(Number((value * ease(share)).toFixed(digits)))
}

/** The tools for one frame of one scene. */
class Ink {
  constructor(pen, style, u, time) {
    Object.assign(this, { pen, style, u, time })
    pen.lineCap = pen.lineJoin = 'round'
  }
  /** 0 before a part appears, 1 when it is complete. */
  since(at, length = 0.6) {
    return clamp((this.time - at) / length)
  }
  glow(color) {
    const { glow } = this.style
    this.pen.shadowColor = glow ? color : 'transparent'
    this.pen.shadowBlur = glow ? glow * this.u : 0
  }
  /** Draw the first `share` of a line through `points`, as a hand would. */
  trace(points, share = 1, { color = this.style.ink, width = 1, dash, fill, alpha = 1 } = {}) {
    if (share <= 0 || points.length < 2) return
    const { pen, u, style } = this
    const rough = style.rough * u * 0.55
    const shaky = rough ? points.map(([x, y], i) => [x + noise(i + points[0][0]) * rough, y + noise(i * 3 + points[0][1]) * rough]) : points
    const steps = shaky.slice(1).map(([x, y], i) => Math.hypot(x - shaky[i][0], y - shaky[i][1]))
    let left = steps.reduce((a, b) => a + b, 0) * Math.min(1, share)
    pen.save()
    pen.globalAlpha *= alpha
    pen.beginPath()
    pen.moveTo(...shaky[0])
    for (let i = 0; i < steps.length && left > 0; i++) {
      const part = Math.min(1, left / (steps[i] || 1))
      pen.lineTo(shaky[i][0] + (shaky[i + 1][0] - shaky[i][0]) * part, shaky[i][1] + (shaky[i + 1][1] - shaky[i][1]) * part)
      left -= steps[i]
    }
    if (fill) {
      pen.globalAlpha *= share
      pen.fillStyle = fill
      pen.fill()
      pen.globalAlpha /= share
    }
    if (width) {
      this.glow(color)
      pen.strokeStyle = color
      pen.lineWidth = style.line * u * width
      if (dash) pen.setLineDash(dash.map((d) => d * u))
      pen.stroke()
    }
    pen.restore()
  }
  circle(x, y, r, share, options) {
    const count = Math.max(24, Math.round(r / this.u) * 3)
    this.trace(Array.from({ length: count + 1 }, (_, i) => [x + r * Math.cos((i / count) * 2 * Math.PI - Math.PI / 2), y + r * Math.sin((i / count) * 2 * Math.PI - Math.PI / 2)]), share, options)
  }
  box(x, y, w, h, share, options) {
    const r = Math.min(this.u * 2, w / 2, h / 2)
    const points = []
    for (const [cx, cy, from] of [[x + w - r, y + r, -90], [x + w - r, y + h - r, 0], [x + r, y + h - r, 90], [x + r, y + r, 180]]) {
      for (let a = 0; a <= 90; a += 30) points.push([cx + r * Math.cos(((from + a) * Math.PI) / 180), cy + r * Math.sin(((from + a) * Math.PI) / 180)])
    }
    this.trace([...points, points[0]], share, options)
  }
  arrow([x1, y1], [x2, y2], share, options) {
    const steps = 12
    this.trace(Array.from({ length: steps + 1 }, (_, i) => [x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps]), share, options)
    if (share < 0.9) return
    const angle = Math.atan2(y2 - y1, x2 - x1)
    const size = this.u * 2.4
    this.trace([-2.5, 0, 2.5].map((a) => (a ? [x2 + size * Math.cos(angle + a), y2 + size * Math.sin(angle + a)] : [x2, y2])), 1, { ...options, dash: undefined })
  }
  dot(x, y, r, color = this.style.accent, alpha = 1) {
    const { pen } = this
    pen.save()
    pen.globalAlpha *= clamp(alpha)
    this.glow(color)
    pen.fillStyle = color
    pen.beginPath()
    pen.arc(x, y, r, 0, 7)
    pen.fill()
    pen.restore()
  }
  /** Small dots that travel from one point to another, again and again. */
  travel([x1, y1], [x2, y2], from, { count = 2, speed = 0.7, color } = {}) {
    if (this.time < from) return
    for (let i = 0; i < count; i++) {
      const way = ((this.time - from) * speed + i / count) % 1
      this.dot(x1 + (x2 - x1) * way, y1 + (y2 - y1) * way, this.u * 0.9, color, Math.sin(way * Math.PI) * 1.5)
    }
  }
  icon(name, x, y, size, share, color = this.style.ink) {
    if (!has(name) || share <= 0) return
    const { pen, style, u } = this
    pen.save()
    pen.translate(x - size / 2, y - size / 2)
    pen.scale(size / 24, size / 24)
    this.glow(color)
    pen.strokeStyle = color
    pen.lineWidth = (style.line * u * 24) / size
    pen.setLineDash(share < 1 ? [share * 60, 60] : [])
    pen.stroke(icon(name))
    pen.restore()
  }
  font(size) {
    const { font, weight, big } = this.style
    this.pen.font = `${weight} ${Math.round(size * big)}px ${font}`
  }
  lines(text, size, width) {
    this.font(size)
    const out = []
    for (const word of text.split(' ')) {
      const longer = out.length ? `${out.at(-1)} ${word}` : word
      if (out.length && this.pen.measureText(longer).width <= width) out[out.length - 1] = longer
      else out.push(word)
    }
    return out
  }
  /** Text in at most `most` lines. It gets smaller until it fits. Returns the height it used. */
  text(text, x, y, size, share, { width = Infinity, most = 2, align = 'center', color = this.style.ink, middle = false } = {}) {
    if (!text) return 0
    const { pen, style, u } = this
    const words = style.caps ? text.toUpperCase() : text
    let lines = this.lines(words, size, width)
    while (size > 2.2 * u && (lines.length > most || lines.some((l) => pen.measureText(l).width > width))) {
      size *= 0.93
      lines = this.lines(words, size, width)
    }
    const high = size * 1.18
    if (share > 0) {
      pen.save()
      pen.globalAlpha *= share
      pen.textAlign = align
      pen.textBaseline = 'middle'
      this.glow(color)
      pen.fillStyle = color
      const top = y + (1 - share) * u * 2 + high / 2 - (middle ? (lines.length * high) / 2 : 0)
      lines.forEach((line, i) => pen.fillText(line, x, top + i * high))
      pen.restore()
    }
    return lines.length * high
  }
  /** A round sign with an icon, or with the first letter where there is none. */
  sign(item, x, y, r, { hot = false, share = this.since(item.at) } = {}) {
    if (share <= 0) return
    const { style, pen } = this
    const color = hot ? style.accent : style.ink
    const size = r * (0.7 + 0.3 * spring(share))
    this.circle(x, y, size, ease(share), style.solid ? { fill: color, color } : { color, fill: `${color}14` })
    const inside = style.solid ? style.back : color
    if (has(item.icon)) this.icon(item.icon, x, y, size * 1.1, ease(share), inside)
    else {
      pen.save()
      this.text(item.label.slice(0, 1).toUpperCase(), x, y, size, ease(share), { color: inside, middle: true, most: 1 })
      pen.restore()
    }
  }
  words(item, x, y, width, options = {}) {
    const share = ease(this.since(item.at + 0.15))
    const { size = 5.4, ...rest } = options
    const used = this.text(item.label, x, y, size * this.u, share, { width, ...rest })
    return used + this.text(item.detail, x, y + used, size * 0.76 * this.u, share, { width, ...rest, color: this.style.soft })
  }
}

const withValue = (item) => typeof item.value === 'number'
const valueText = (item, share) => `${counting(item.value, share)}${item.unit ? (item.unit === '%' ? '%' : ` ${item.unit}`) : ''}`

const KINDS = {
  steps(ink, items, { x, y, w, h }) {
    const { u } = ink
    const across = w > h * 1.25 && items.length <= 4
    if (across) {
      const cell = w / items.length
      const r = Math.min(cell * 0.31, h * 0.27)
      const cy = y + h * 0.36
      items.forEach((item, i) => {
        const cx = x + cell * (i + 0.5)
        if (i) {
          const ends = [[cx - cell + r + 1.6 * u, cy], [cx - r - 1.8 * u, cy]]
          ink.arrow(...ends, ink.since(item.at - 0.3, 0.4), { color: ink.style.soft })
          ink.travel(...ends, item.at + 0.4)
        }
        ink.sign(item, cx, cy, r, { hot: i === items.length - 1 })
        ink.words(item, cx, cy + r + 2.5 * u, cell * 0.94)
      })
      return
    }
    const cell = h / items.length
    const r = Math.min(cell * 0.33, 11 * u)
    const cx = x + r + 4 * u
    items.forEach((item, i) => {
      const cy = y + cell * (i + 0.5)
      if (i) {
        const ends = [[cx, cy - cell + r + u], [cx, cy - r - u]]
        ink.arrow(...ends, ink.since(item.at - 0.3, 0.4), { color: ink.style.soft })
        ink.travel(...ends, item.at + 0.4, { count: 1 })
      }
      ink.sign(item, cx, cy, r, { hot: i === items.length - 1 })
      const left = cx + r + 4 * u
      const lines = item.detail ? 5.4 : 3.2
      ink.words(item, left, cy - lines * u * 1.05, x + w - left, { align: 'left', most: 1, size: 6 })
    })
  },

  cycle(ink, items, { x, y, w, h }) {
    const { u, time } = ink
    const n = items.length
    const r = Math.min(9 * u, h * 0.13)
    const [cx, cy] = [x + w / 2, y + h / 2 - 1.5 * u]
    const [rx, ry] = [Math.min(w * 0.34, h * 0.62), h / 2 - r - 5 * u]
    const point = (turn) => [cx + rx * Math.cos((turn - 0.25) * 2 * Math.PI), cy + ry * Math.sin((turn - 0.25) * 2 * Math.PI)]
    const all = Math.max(...items.map((i) => i.at))
    // The way around stays clear of the signs and of the words under them.
    const free = ([px, py]) => items.every((_, i) => {
      const [sx, sy] = point(i / n)
      return Math.hypot(px - sx, py - sy) > r + u && !(Math.abs(px - sx) < 13 * u && py > sy && py < sy + r + (items[i].detail ? 12 : 8) * u)
    })
    items.forEach((item, i) => {
      const next = items[(i + 1) % n]
      const share = ink.since(i === n - 1 ? all + 0.3 : next.at - 0.3, 0.5)
      ink.trace(Array.from({ length: 41 }, (_, k) => point((i + k / 40) / n)).filter(free), share, { color: ink.style.soft, dash: [2, 2.4] })
    })
    if (time > all + 0.5) [0, 0.5].map((k) => point((time - all) * 0.22 + k)).filter(free).forEach((at) => ink.dot(...at, 1.3 * u))
    const active = time > all + 0.5 ? Math.round(((time - all) * 0.22 % 1) * n) % n : -1
    items.forEach((item, i) => {
      const [px, py] = point(i / n)
      if (ink.since(item.at) > 0 && !ink.style.solid) ink.circle(px, py, r, 1, { fill: ink.style.back, width: 0 })
      ink.sign(item, px, py, r, { hot: i === active })
      ink.words(item, px, py + r + 0.8 * u, w * 0.36, { size: 4.8, most: 1 })
    })
  },

  hub(ink, items, { x, y, w, h }) {
    const { u } = ink
    const [middle, ...others] = items
    const [cx, cy] = [x + w / 2, y + h / 2 - 2 * u]
    const r = Math.min(8 * u, h * 0.12)
    const start = others.length === 2 ? 0.5 : -0.25 + (others.length === 4 ? 0.125 : 0)
    const wide = others.length === 4 ? Math.min(w * 0.53, h * 1.3) : Math.min(w * 0.38, h * 0.85)
    others.forEach((item, i) => {
      const turn = (start + i / others.length) * 2 * Math.PI
      const [px, py] = [cx + wide * Math.cos(turn), cy + (h / 2 - r - 4 * u) * Math.sin(turn)]
      const way = Math.hypot(px - cx, py - cy)
      const along = (d) => [cx + ((px - cx) * d) / way, cy + ((py - cy) * d) / way]
      const ends = [along(way - r - u), along(r * 1.55 + u)]
      ink.trace(ends, ink.since(item.at, 0.4), { color: ink.style.soft })
      ink.travel(...ends, item.at + 0.4)
      ink.sign(item, px, py, r)
      ink.words(item, px, py + r + 0.8 * u, w * 0.32, { size: 4.6, most: 1 })
    })
    ink.sign(middle, cx, cy, r * 1.5, { hot: true })
    ink.words({ ...middle, detail: '' }, cx, cy + r * 1.5 + u, w * 0.34, { size: 5.2, most: 1 })
  },

  compare(ink, items, { x, y, w, h }) {
    const { u } = ink
    const pair = items.slice(0, 2)
    const scale = pair.length === 2 && pair.every((i) => i.value > 0)
    const most = Math.max(...pair.map((i) => i.value ?? 0))
    const full = Math.min(w * 0.19, h * 0.29)
    const cy = y + full + u
    ink.trace([[x + w / 2, y + 2 * u], [x + w / 2, y + h - 4 * u]], ink.since(pair[0].at, 0.7), { color: ink.style.soft, dash: [1.5, 2] })
    pair.forEach((item, i) => {
      const cx = x + w * (0.25 + i * 0.5)
      const share = ink.since(item.at, 0.8)
      if (scale) {
        // The area shows the value, so twice as much looks twice as big.
        const hot = item.value === most
        const r = Math.max(0.8 * u, full * Math.sqrt(item.value / most))
        const color = hot ? ink.style.accent : ink.style.ink
        ink.circle(cx, cy + full - r, r * spring(share), ease(share), { color, fill: ink.style.solid ? color : `${color}30` })
        if (r > 6 * u) ink.icon(item.icon, cx, cy + full - r, r * 0.9, ease(share), ink.style.solid ? ink.style.back : color)
      } else ink.sign(item, cx, cy, full * 0.9, { hot: i === 1 })
      let top = cy + full + 2.5 * u
      if (withValue(item)) top += ink.text(valueText(item, ink.since(item.at, 1)), cx, top, 8 * u, ease(share * 2), { width: w * 0.46, most: 1, color: scale && item.value === most ? ink.style.accent : ink.style.ink })
      ink.words(item, cx, top, w * 0.45)
    })
  },

  bars(ink, items, { x, y, w, h }) {
    const { u } = ink
    const most = Math.max(...items.map((i) => Math.abs(i.value ?? 0)), 1e-9)
    const cell = h / items.length
    const thick = Math.min(cell * 0.42, 9 * u)
    items.forEach((item, i) => {
      const top = y + cell * i + (cell - thick - 7 * u) / 2
      const share = ease(ink.since(item.at, 0.9))
      const hot = Math.abs(item.value ?? 0) === most
      const color = hot ? ink.style.accent : ink.style.ink
      const name = item.detail ? `${item.label}, ${item.detail}` : item.label
      ink.text(name, x + u, top, 4.8 * u, ease(ink.since(item.at)), { align: 'left', width: w * 0.95, most: 1 })
      const long = Math.max(u, (w * 0.7 * Math.abs(item.value ?? 0)) / most) * share
      if (share > 0) ink.box(x + u, top + 6.6 * u, Math.max(long, u), thick, 1, { color, fill: ink.style.solid ? color : `${color}38` })
      if (withValue(item)) ink.text(valueText(item, ink.since(item.at, 0.9)), x + long + 3.5 * u, top + 6.6 * u + thick / 2, 5.6 * u, share, { align: 'left', width: w * 0.27, most: 1, middle: true, color })
    })
  },

  number(ink, [item], { x, y, w, h }) {
    const { u } = ink
    const cx = x + w / 2
    const share = ink.since(item.at, 1.4)
    const crowd = has(item.icon) ? item.icon : null
    // A crowd of small signs fills up while the number counts.
    if (crowd) {
      const [columns, rows] = [12, 3]
      const cell = Math.min((w * 0.94) / columns, (h * 0.42) / rows)
      for (let i = 0; i < columns * rows; i++) {
        const on = clamp(share * columns * rows - i)
        ink.icon(crowd, cx + ((i % columns) - (columns - 1) / 2) * cell, y + cell * (Math.floor(i / columns) + 0.5), cell * 0.68, on, i % 7 === 3 ? ink.style.accent : ink.style.soft)
      }
    }
    const top = y + (crowd ? h * 0.47 : h * 0.18)
    const big = `${counting(item.value ?? 0, share)}${item.unit === '%' ? '%' : ''}`
    const used = ink.text(withValue(item) ? big : item.label, cx, top, 17 * u, ease(share * 3), { width: w * 0.94, most: 1, color: ink.style.accent })
    if (withValue(item)) ink.words({ ...item, label: item.unit && item.unit !== '%' && !item.label.toLowerCase().includes(item.unit.toLowerCase()) ? `${item.unit}, ${item.label}` : item.label }, cx, top + used, w * 0.9, { size: 6.4, most: 1 })
  },

  network(ink, items, { x, y, w, h }) {
    const { u, time } = ink
    const n = items.length
    const sizes = items.map((_, i) => (i === n - 1 ? 2 : i ? 5 : 4))
    const high = h - 13 * u
    const place = (i, k) => [x + (w * (i + 0.5)) / n, y + (high * (k + 0.5)) / sizes[i]]
    const wave = ((time - items.at(-1).at) * 0.8) % (n + 0.6)
    items.forEach((item, i) => {
      if (!i) return
      const share = ink.since(item.at - 0.2, 0.6)
      for (let a = 0; a < sizes[i - 1]; a++) {
        for (let b = 0; b < sizes[i]; b++) {
          const [from, to] = [place(i - 1, a), place(i, b)]
          ink.trace([from, to], share, { color: ink.style.soft, width: 0.4, alpha: 0.6 })
          const way = wave - i + 0.5
          if (share === 1 && way > 0 && way < 1 && noise(a * 7 + b * 13 + i) > 0.1) ink.dot(from[0] + (to[0] - from[0]) * way, from[1] + (to[1] - from[1]) * way, 0.8 * u)
        }
      }
    })
    items.forEach((item, i) => {
      const share = ink.since(item.at)
      for (let k = 0; k < sizes[i]; k++) {
        const lit = share === 1 && Math.abs(wave - i - 0.5) < 0.3 && noise(k * 5 + i) > -0.3
        const [px, py] = place(i, k)
        const color = lit ? ink.style.accent : ink.style.ink
        ink.circle(px, py, Math.min(3.4 * u, (high / sizes[i]) * 0.34), ease(share * 1.5 - k * 0.1), { color, fill: lit ? color : ink.style.back })
      }
      ink.words(item, x + (w * (i + 0.5)) / n, y + high + 1.5 * u, (w / n) * 0.96, { size: 4.8, most: 1 })
    })
  },

  signals(ink, items, { x, y, w, h }) {
    const { u, time } = ink
    const cell = h / items.length
    items.forEach((item, i) => {
      const share = ink.since(item.at, 0.5)
      if (share <= 0) return
      const base = y + cell * (i + 0.78)
      const tall = Math.min(cell * 0.5, 20 * u)
      ink.text(item.detail ? `${item.label}, ${item.detail}` : item.label, x + u, y + cell * i, Math.min(5 * u, cell * 0.2), share, { align: 'left', width: w * 0.95, most: 1 })
      const points = []
      const seconds = 3 // of signal across the panel
      const now = time - item.at
      for (let k = 0; k <= 240; k++) {
        const at = now - seconds + (k / 240) * seconds
        if (at < 0) continue
        points.push([x + (w * k) / 240, base - tall * fires(item.activity, at, i) + noise(Math.round(at * 80) + i) * 0.25 * u])
      }
      const color = item.activity === 'bursts' ? ink.style.accent : ink.style.ink
      if (points.length > 1) ink.trace(points, 1, { color, width: 0.9 })
      const [px, py] = points.at(-1) ?? []
      if (px) ink.dot(px, py, 1.1 * u, ink.style.accent)
    })
  },

  drawing(ink, _items, { x, y, w, h }, shapes) {
    const { u, time, pen, style } = ink
    const scale = Math.min(w, h) / 100
    const [sx, sy] = [w / 100, h / 100]
    for (const shape of shapes) {
      const share = ink.since(shape.at, 0.7)
      if (share <= 0) continue
      const color = shape.highlight ? style.accent : style.ink
      const age = Math.max(0, time - shape.at - 0.7)
      let [px, py] = [x + shape.x * sx, y + shape.y * sy]
      if (shape.motion === 'shake') px += Math.sin(age * 26) * 0.7 * u * Math.exp(-(age % 1.6) * 3)
      if (shape.motion === 'drift') py += Math.sin(age * 1.8) * 1.4 * u
      const beat = shape.motion === 'pulse' ? 1 + 0.07 * Math.sin(age * 5) : 1
      const [bw, bh] = [shape.width * sx * beat, shape.height * sy * beat]
      const look = { color, fill: style.solid && shape.highlight ? color : `${color}1c` }
      const inside = style.solid && shape.highlight ? style.back : color
      const to = [x + shape.to_x * sx, y + shape.to_y * sy]
      if (shape.type === 'circle') ink.circle(px, py, Math.max(2 * u, Math.min(bw, bh) / 2), ease(share), look)
      if (shape.type === 'box') ink.box(px - bw / 2, py - bh / 2, bw, bh, ease(share), look)
      if (shape.type === 'circle' || shape.type === 'box') {
        if (has(shape.icon)) ink.icon(shape.icon, px, shape.text ? py - bh * 0.16 : py, Math.min(bw, bh) * (shape.text ? 0.4 : 0.6), ease(share), inside)
        ink.text(shape.text, px, has(shape.icon) ? py + bh * 0.24 : py, 4.4 * u, ease(share * 1.5 - 0.5), { width: Math.max((shape.type === 'circle' ? Math.min(bw, bh) : bw) * 0.84, 8 * u), color: inside, middle: true })
      }
      if (shape.type === 'text') ink.text(shape.text, px, py, clamp(shape.height || 5, 4, 9) * scale, ease(share), { width: Math.max(shape.width, 20) * sx, color, middle: true })
      if (shape.type === 'icon') {
        pen.save()
        pen.translate(px, py)
        if (shape.motion === 'spin') pen.rotate(age * 1.5)
        ink.icon(shape.icon, 0, 0, Math.max(8 * u, Math.min(shape.width, shape.height) * scale) * beat, ease(share), color)
        pen.restore()
      }
      if (shape.type === 'line') ink.trace([[px, py], to], ease(share), { color })
      if (shape.type === 'arrow') ink.arrow([px, py], to, ease(share), { color })
      if ((shape.type === 'line' || shape.type === 'arrow') && shape.motion === 'flow') ink.travel([px, py], to, shape.at + 0.6)
      if (shape.type === 'wave') {
        const [dx, dy] = [to[0] - px, to[1] - py]
        const long = Math.hypot(dx, dy) || 1
        ink.trace(Array.from({ length: 61 }, (_, k) => {
          const side = Math.sin((k / 60) * (long / (7 * u)) * Math.PI * 2 - age * 5) * 2.2 * u
          return [px + (dx * k) / 60 - (dy / long) * side, py + (dy * k) / 60 + (dx / long) * side]
        }), ease(share), { color })
      }
      if (shape.type === 'dots') {
        for (let k = 0; k < 14; k++) {
          const move = shape.motion === 'none' ? 0 : age * 0.5
          ink.dot(px + (bw / 2) * noise(k + 1) + Math.sin(move * 2 + k) * u, py + (bh / 2) * noise(k + 40) + Math.cos(move * 2.3 + k) * u, 0.9 * u, color, share * 14 - k)
        }
      }
    }
  },
}

/** The height of a nerve signal at one moment: a sharp peak, then a small dip. */
function fires(activity, at, seed) {
  const every = { quiet: 0, rare: 1.7, steady: 0.38, bursts: 1.5 }[activity] ?? 0
  if (!every) return 0
  const peak = (t) => (t < -0.02 || t > 0.12 ? 0 : t < 0 ? 1 + t / 0.02 : t < 0.03 ? 1 - (t / 0.03) * 1.2 : -0.2 * (1 - (t - 0.03) / 0.09))
  const local = (at + seed * 0.21) % every
  if (activity !== 'bursts') return peak(local - 0.2)
  return [0.2, 0.3, 0.4, 0.5].reduce((sum, t) => sum + peak((local - t) * 1.4), 0)
}

const backs = {
  blueprint(pen, { x, y, w, h }, u) {
    pen.strokeStyle = '#fff'
    for (const [step, alpha] of [[4, 0.05], [20, 0.11]]) {
      pen.globalAlpha *= alpha
      pen.lineWidth = Math.max(1, u * 0.12)
      pen.beginPath()
      for (let a = x; a < x + w; a += step * u) pen.rect(a, y - 1, 0, h + 2)
      for (let b = y; b < y + h; b += step * u) pen.rect(x - 1, b, w + 2, 0)
      pen.stroke()
      pen.globalAlpha /= alpha
    }
  },
  chalk(pen, { x, y, w, h }, u) {
    // Old chalk that was wiped away.
    pen.strokeStyle = '#fff'
    pen.lineCap = 'round'
    pen.globalAlpha *= 0.025
    for (let i = 0; i < 16; i++) {
      pen.lineWidth = u * (7 + 6 * noise(i + 9))
      const [a, b] = [x + (w * (noise(i) + 1)) / 2, y + (h * (noise(i + 50) + 1)) / 2]
      pen.beginPath()
      pen.moveTo(a, b)
      pen.lineTo(a + 32 * u, b - 9 * u)
      pen.stroke()
    }
    pen.globalAlpha /= 0.025
  },
  neon(pen, { x, y, w, h }) {
    const light = pen.createRadialGradient(x + w / 2, y + h * 0.5, 0, x + w / 2, y + h * 0.5, Math.max(w, h) * 0.7)
    light.addColorStop(0, '#3a1d6e80')
    light.addColorStop(1, '#3a1d6e00')
    pen.fillStyle = light
    pen.fillRect(x, y, w, h)
  },
  notebook(pen, { x, y, w, h }, u) {
    pen.lineWidth = Math.max(1, u * 0.14)
    pen.strokeStyle = '#5b84c426'
    pen.beginPath()
    for (let b = y + 7 * u; b < y + h; b += 7 * u) pen.rect(x - 1, b, w + 2, 0)
    pen.stroke()
  },
}

/** The empty sheet that a scene is drawn on. `alpha` below 1 lets the video shine through. */
export function drawBack(pen, style, area, alpha = 1) {
  const u = Math.min(area.w, area.h) / 100
  pen.save()
  pen.beginPath()
  pen.rect(area.x, area.y, area.w, area.h)
  pen.clip()
  const over = pen.globalAlpha
  pen.globalAlpha = over * alpha
  pen.fillStyle = STYLES[style].back
  pen.fillRect(area.x, area.y, area.w, area.h)
  pen.globalAlpha = over
  backs[style]?.(pen, area, u)
  pen.restore()
}

/** One moment of a scene. `time`: seconds since it started. `area`: where to draw, without the margins. */
export function drawScene(pen, style, scene, time, area) {
  const u = Math.min(area.w, area.h * 1.15) / 100
  const ink = new Ink(pen, STYLES[style], u, time)
  pen.save()
  const [x, w] = [area.x + 5 * u, area.w - 10 * u]
  let y = area.y + 5 * u
  if (scene.title) {
    const share = ease(ink.since(0.05, 0.5))
    y += ink.text(scene.title, x + w / 2, y, 7 * u, share, { width: w, most: 2 }) + 1.2 * u
    const half = Math.min(w * 0.2, 14 * u)
    ink.trace([[x + w / 2 - half, y], [x + w / 2, y], [x + w / 2 + half, y]], ease(ink.since(0.25, 0.5)), { color: ink.style.accent, width: 1.2 })
    y += 4 * u
  }
  const body = { x, y, w, h: area.y + area.h - y - 3 * u }
  if (scene.kind === 'drawing' ? scene.shapes.length : scene.items.length) KINDS[scene.kind]?.(ink, scene.items, body, scene.shapes)
  pen.restore()
}

export const loadFonts = () => Promise.all(['700 40px "Caveat Variable"', '600 40px "Instrument Sans Variable"'].map((f) => document.fonts.load(f)))
