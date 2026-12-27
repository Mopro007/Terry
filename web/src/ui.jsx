import { useEffect, useRef, useState } from 'react'

export const AREAS = { core: 'Brain-inspired AI', bci: 'Brain-computer interfaces', brain_data: 'AI for brain data' }
export const STATUS = {
  pick: 'Two drafts, pick one', draft: 'Waiting for your review', approved: 'Approved, ready to record', filmed: 'Filmed', posted: 'Posted',
}

export const words = (text) => (text.match(/\S+/g) ?? []).length
export const seconds = (text, wpm = 150) => Math.round((words(text) / wpm) * 60)
export const length = (text) => `${words(text)} words, about ${seconds(text)} seconds`
export const spoken = (script) => `${script.hook}\n\n${script.body}`
export const day = (date, options = { day: 'numeric', month: 'long' }) => new Intl.DateTimeFormat('en-GB', options).format(new Date(date))

const ICONS = {
  papers: 'M5 4h11l3 3v13H5zM8.5 11h7M8.5 15h7',
  scripts: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  teleprompter: 'M3 7h12v10H3zM15 11l6-3v8l-6-3',
  trends: 'M3 17l5-6 4 3 8-9M15 5h5v5',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M13 7a2 2 0 104 0a2 2 0 10-4 0M7 17a2 2 0 104 0a2 2 0 10-4 0',
  close: 'M6 6l12 12M18 6L6 18',
}
export const Icon = ({ name }) => (
  <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
    <path d={ICONS[name]} />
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
    document.documentElement.style.overflow = 'hidden'
    return () => {
      dialog.close()
      document.documentElement.style.overflow = ''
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

export function Band({ title, sub, onSettings, children }) {
  return (
    <header className="band">
      <div className="row sp top-row">
        <div>
          <h1>{title}</h1>
          <p className="sub">{sub}</p>
        </div>
        <button className="x" onClick={onSettings} aria-label="Settings">
          <Icon name="settings" />
        </button>
      </div>
      {children ?? <div className="gap" />}
    </header>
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

export const Loading = () => (
  <p className="soft loading" role="status">
    Loading
  </p>
)

export const Rate = ({ value, onRate }) => (
  <div className="rate" role="group" aria-label="Your rating">
    <span className="soft sm">Your rating</span>
    {[1, 2, 3, 4, 5].map((n) => (
      <button key={n} className={value >= n ? 'on' : ''} aria-pressed={value === n} aria-label={`${n} of 5`} onClick={() => onRate(value === n ? 0 : n)}>
        <b>{n}</b>
      </button>
    ))}
  </div>
)

export const PARTS = [
  ['appeal', 'Video appeal'],
  ['relevance', 'Relevance'],
  ['buzz', 'Buzz'],
  ['citations', 'Citations'],
]
export const usedParts = (parts, weights) => PARTS.filter(([key]) => weights[key] > 0 && parts[key] !== null)

export function PartsBar({ parts, weights }) {
  const used = usedParts(parts, weights)
  const sum = used.reduce((n, [key]) => n + weights[key], 0)
  return (
    <div className="parts" role="img" aria-label={used.map(([key, name]) => `${name} ${parts[key]}`).join(', ')}>
      {used.map(([key]) => (
        <i key={key} className={`p-${key}`} style={{ width: `${(weights[key] * parts[key]) / sum}%` }} />
      ))}
    </div>
  )
}

export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    toast('Copied')
  } catch {
    toast('Your browser blocked copying')
  }
}
