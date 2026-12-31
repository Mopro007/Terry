import { useEffect, useRef, useState } from 'react'
import { leave, useTyped } from './motion.js'

export const STATUS = {
  pick: 'Two drafts, pick one', draft: 'Waiting for your review', approved: 'Approved, ready to record', filmed: 'Filmed', posted: 'Posted',
}

export const words = (text) => (text.match(/\S+/g) ?? []).length
export const seconds = (text, wpm = 150) => Math.round((words(text) / wpm) * 60)
export const length = (text) => `${words(text)} words, about ${seconds(text)} seconds`
export const spoken = (script) => `${script.hook}\n\n${script.body}`
export const day = (date, options = { day: 'numeric', month: 'long' }) => new Intl.DateTimeFormat('en-GB', options).format(new Date(date))

// Icons from Lucide (https://lucide.dev), ISC License.
const ICONS = {
  papers: 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2zM14 2v5a1 1 0 0 0 1 1h5M10 9H8M16 13H8M16 17H8',
  scripts: 'M13 21h8M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z',
  teleprompter: 'm16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5M4 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z',
  trends: 'M16 7h6v6M22 7l-8.5 8.5-5-5L2 17',
  account: 'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2M8 7a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
  admin: 'M4 3h5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM15 3h5a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM15 12h5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM4 16h5a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z',
  settings: 'M10 5H3M12 19H3M14 3v4M16 17v4M21 12h-9M21 19h-5M21 5h-7M8 10v4M8 12H3',
  about: 'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M12 16v-4M12 8h.01',
  close: 'M18 6 6 18M6 6l12 12',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14',
  back: 'M12 6a2 2 0 0 0-3.414-1.414l-6 6a2 2 0 0 0 0 2.828l6 6A2 2 0 0 0 12 18zM22 6a2 2 0 0 0-3.414-1.414l-6 6a2 2 0 0 0 0 2.828l6 6A2 2 0 0 0 22 18z',
  restart: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5',
  check: 'M20 6 9 17l-5-5',
  play: 'M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z',
  pause: 'M15 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM6 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z',
  silences: 'M2 10v3M6 6v11M10 3v18M14 8v7M18 5v13M22 10v3',
  captions: 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM7 15h4m4 0h2M7 11h2m4 0h4',
  animations: 'M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594zM20 2v4M22 4h-4',
  transitions: 'M8 9a7 7 0 1 0 14 0 7 7 0 1 0-14 0M2 15a7 7 0 1 0 14 0 7 7 0 1 0-14 0',
  music: 'M21 16V3a1 1 0 0 0-1.28-.96l-10 2.917a1 1 0 0 0-.72.96V19M15 16a3 3 0 1 0 6 0 3 3 0 1 0-6 0M3 19a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
}
export const Icon = ({ name, className = '' }) => (
  <svg className={`ic ${className}`} viewBox="0 0 24 24" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
)

/** One nerve spike, `half` wide on each side: a slow rise, the peak, the dip below the resting line, and the recovery. */
export const spike = (x, base, peak, half) => {
  const h = base - peak
  const at = (dx, y) => `${(x + dx * half).toFixed(1)} ${y.toFixed(1)}`
  return `M${at(-1, base)}C${at(-0.6, base)} ${at(-0.4, base - h * 0.03)} ${at(-0.28, base - h * 0.14)}C${at(-0.16, base - h * 0.3)} ${at(-0.1, peak)} ${at(0, peak)}C${at(0.12, peak)} ${at(0.14, base + h * 0.13)} ${at(0.32, base + h * 0.13)}C${at(0.5, base + h * 0.13)} ${at(0.6, base)} ${at(1, base)}`
}
/** Terry reading: glasses looking down into an open book. The app icon is the full drawing. */
export const Mark = () => (
  <svg className="mark" viewBox="0 0 24 24" aria-hidden="true">
    <g transform="rotate(-6 12 7.5)">
      <circle cx="6.9" cy="7.5" r="4" />
      <circle cx="17.1" cy="7.5" r="4" />
      <path d="M10.9 6.9q1.1-.8 2.2 0" />
    </g>
    <path d="M7.1 9v.2M17 8v.2" strokeWidth="2.6" />
    <path d="M12 16.4C9.5 14.9 6 14.5 3 14.8V20C6 19.7 9.5 20 12 21.5C14.5 20 18 19.7 21 20V14.8C18 14.5 14.5 14.9 12 16.4Z" fill="currentColor" strokeWidth="1" />
  </svg>
)

/** The same Terry, large enough for a face. When Terry is busy, the eyes circle in the glasses and a page turns. */
export const Terry = ({ busy, className = '' }) => (
  <svg className={`terry ${busy ? 'busy' : ''} ${className}`} viewBox="20 24 216 216" aria-hidden="true">
    <circle className="face" cx="128" cy="110" r="78" />
    <g transform="translate(128 104) rotate(-6)">
      <g className="eye" style={{ transformOrigin: '-38px 0' }}>
        <ellipse cx="-38" cy="13" rx="9" ry="12" />
      </g>
      <g className="eye" style={{ transformOrigin: '38px 0' }}>
        <ellipse cx="38" cy="13" rx="9" ry="12" />
      </g>
      <g className="glasses">
        <circle cx="-38" r="32" />
        <circle cx="38" r="32" />
        <path d="M-6 -5Q0 -13 6 -5" />
      </g>
    </g>
    <path className="book" d="M128 162C104 146 66 140 34 142V214C66 212 104 218 128 234C152 218 190 212 222 214V142C190 140 152 146 128 162Z" />
    {busy && <path className="leaf" d="M128 162C152 146 190 140 222 142V214C190 212 152 218 128 234Z" />}
    <path className="spine" d="M128 162V234" />
  </svg>
)

/** Text that types itself. The whole text keeps its place from the start, so nothing below it moves. */
export function Typed({ text, ...options }) {
  const count = useTyped(text, options)
  return (
    <>
      {text.slice(0, count)}
      <i className={`caret ${count < text.length ? '' : 'rest'}`} aria-hidden="true" />
      <span className="untyped">{text.slice(count)}</span>
    </>
  )
}

/** The yellow part of a page ends in the shape of an open book. */
export const Edge = () => (
  <svg className="edge" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">
    <path d="M0 0H100V6C80 1 60 6 50 22C40 6 20 1 0 6Z" />
  </svg>
)

export const toast = (text) => window.dispatchEvent(new CustomEvent('terry:toast', { detail: text }))
/** Run an action and show its error, if any, as a toast. */
export const attempt = (work) => work().catch((error) => toast(error.message))

export function Toast() {
  const ref = useRef()
  const [text, setText] = useState('')
  useEffect(() => {
    let timer
    const show = ({ detail }) => {
      setText(detail)
      clearTimeout(timer)
      // Hiding first puts it above a dialog that opened later.
      ref.current.hidePopover?.()
      ref.current.showPopover?.()
      timer = setTimeout(() => ref.current?.hidePopover?.(), 2600 + detail.length * 25)
    }
    window.addEventListener('terry:toast', show)
    return () => window.removeEventListener('terry:toast', show)
  }, [])
  return (
    <div id="toast" popover="manual" role="status" ref={ref}>
      {text}
    </div>
  )
}

export function Dialog({ id, label, onClose, children }) {
  const ref = useRef()
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    const before = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    return () => {
      dialog.close()
      document.documentElement.style.overflow = before
    }
  }, [])
  return (
    <dialog
      id={id}
      aria-label={label}
      ref={ref}
      onCancel={(event) => {
        event.preventDefault()
        if (event.target === ref.current) onClose()
      }}
      onClick={(event) => event.target === ref.current && onClose()}
    >
      {children}
    </dialog>
  )
}

export const Close = ({ onClick, label = 'Close' }) => (
  <button className="x" onClick={onClick} aria-label={label}>
    <Icon name="close" />
  </button>
)

const seen = new Set() // titles that typed themselves already

export function Band({ title, sub, onSettings, children }) {
  const top = useRef()
  const [away, setAway] = useState(false)
  const [fresh] = useState(() => !seen.has(title))
  useEffect(() => {
    seen.add(title)
  }, [title])
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setAway(!entry.isIntersecting && entry.boundingClientRect.top < 0))
    observer.observe(top.current)
    return () => observer.disconnect()
  }, [])
  return (
    <>
      <header className="band">
        <div className="inner">
          <div className="row sp top-row">
            <div>
              <h1 aria-label={title} ref={top}>
                <Typed text={title} on={fresh} />
              </h1>
              <p className="sub">{sub}</p>
            </div>
            {onSettings && (
              <button className="x" onClick={onSettings} aria-label="Settings">
                <Icon name="settings" />
              </button>
            )}
          </div>
          {children}
        </div>
      </header>
      <Edge />
      {/* What is left of the header while you scroll */}
      <button className={`slim ${away ? 'on' : ''}`} tabIndex={away ? 0 : -1} aria-hidden={!away} aria-label={`${title}, back to the top`} onClick={() => scrollTo({ top: 0, behavior: 'smooth' })}>
        {title}
      </button>
    </>
  )
}

export function Problem({ error, onRetry }) {
  return (
    <div className="box stack" role="alert">
      <p>{error.message}</p>
      <div>
        <button className="sec" onClick={onRetry}>
          Try again
        </button>
      </div>
    </div>
  )
}

/** The loading spinner: Terry reading. */
export const Loading = ({ children = 'Loading' }) => (
  <div className="loading" role="status" aria-label={children}>
    <Terry busy />
    <p>
      <Typed text={children} />
    </p>
  </div>
)
/** A small one, inside a button or a line of text. */
export const Ring = () => <i className="ring" aria-hidden="true" />

export const Rate = ({ value, onRate }) => (
  <div className="rate" role="group" aria-label="Your rating">
    <span className="soft sm">Your rating</span>
    <div>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} className={value >= n ? 'on' : ''} aria-pressed={value === n} aria-label={`${n} of 5`} onClick={() => onRate(value === n ? 0 : n)}>
          {n}
        </button>
      ))}
    </div>
  </div>
)

export const PARTS = [
  ['appeal', 'Video appeal'],
  ['relevance', 'Relevance'],
  ['buzz', 'Buzz'],
  ['citations', 'Citations'],
]
export const usedParts = (parts, weights) => PARTS.filter(([key]) => weights[key] > 0 && parts[key] !== null)

export const Parts = ({ parts, weights }) => (
  <dl className="parts">
    {usedParts(parts, weights).map(([key, name]) => (
      <div key={key}>
        <dt>{name}</dt>
        <dd>{parts[key]}</dd>
      </div>
    ))}
  </dl>
)

/** The shape shows the part of the field: filled, outline or dotted, and a short line for everything else. */
export const Dot = ({ part }) => <i className={`dot part-${part?.shape}`} aria-hidden="true" />

export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    toast('Copied')
  } catch {
    toast('Your browser blocked copying')
  }
}
