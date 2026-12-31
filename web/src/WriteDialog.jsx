import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Close, Dialog, Edge } from './ui.jsx'
import './write.css'

const OWN = 'own'
const MAX = 2000
const EXAMPLE = `For example:
- Start with a question to the viewer
- Two short scenes, before and after the discovery
- A calm, friendly tone, with one joke
- End with what I would build with this`

/** Asks how the script should be told, before Terry writes it. */
export default function WriteDialog({ settings, script, onWrite, onClose }) {
  const { styles } = settings
  const [chosen, setChosen] = useState(settings.scriptStyle)
  const [own, setOwn] = useState(settings.ownStructure)
  const [replaced, setReplaced] = useState('')
  const [model, setModel] = useState(settings.scriptModel)
  const [second, setSecond] = useState(null)
  const [sending, setSending] = useState(false)

  const provider = settings.models.find((m) => m.id === model).provider
  const noKey = new Map(settings.keys.filter((k) => !k.ending && !k.shared).map((k) => [k.provider, k.name]))
  const others = settings.models.filter((m) => m.provider !== provider)
  const rival = second && second !== model ? second : (others.find((m) => !noKey.has(m.provider)) ?? others[0]).id
  const models = (skip) =>
    settings.models
      .filter((m) => m.id !== skip)
      .map((m) => (
        <option key={m.id} value={m.id}>
          {m.name}, {noKey.has(m.provider) ? `needs your ${noKey.get(m.provider)} key` : m.about}
        </option>
      ))

  const adapt = (style) => {
    if (own.trim()) setReplaced(own)
    setOwn(style.beats.map((beat) => `- ${beat}`).join('\n'))
    setChosen(OWN)
  }
  const missing = chosen === OWN && !own.trim()
  const write = async (picked) => {
    setSending(true)
    await onWrite(picked, chosen === OWN ? { id: OWN, structure: own } : { id: chosen })
    setSending(false)
  }

  // It opens over the paper, but outside it, so the paper's own layout rules don't reach in.
  return createPortal(
    <Dialog id="write" label="Choose a style" onClose={onClose}>
      <div className="dlg">
        <div className="dh">
          <div className="row sp top-row">
            <div>
              <h2>How should Terry tell it?</h2>
              <p className="soft sm">{script?.hook ? 'Your current script stays under Older versions.' : 'Pick a style, or describe your own.'}</p>
            </div>
            <Close onClick={onClose} />
          </div>
          <Edge />
        </div>
        <div className="db stack">
          <div className="styles" role="radiogroup" aria-label="Style">
            {styles.map((style) => (
              <Choice key={style.id} name={style.name} about={style.about} checked={chosen === style.id} onChoose={() => setChosen(style.id)}>
                <p className="opening">“{style.opening}”</p>
                <ol className="sm">
                  {style.beats.map((beat) => (
                    <li key={beat}>{beat}</li>
                  ))}
                </ol>
                <div>
                  <button className="sec" onClick={() => adapt(style)}>
                    Change this structure
                  </button>
                </div>
              </Choice>
            ))}
            <Choice name="Your own structure" about="Describe the style you want in your own words." checked={chosen === OWN} onChoose={() => setChosen(OWN)}>
              <textarea aria-label="Your own structure" rows={8} maxLength={MAX} placeholder={EXAMPLE} value={own} onChange={(e) => setOwn(e.target.value)} />
              <p className="soft sm">
                Terry follows this and remembers it for next time. Facts still come only from the paper. {own.length > MAX * 0.8 && `${own.length} of ${MAX} characters.`}
              </p>
              {replaced && (
                <div>
                  <button
                    className="sec"
                    onClick={() => {
                      setOwn(replaced)
                      setReplaced('')
                    }}
                  >
                    Bring back my earlier text
                  </button>
                </div>
              )}
            </Choice>
          </div>
          <label className="field">
            Model
            <select value={model} onChange={(e) => setModel(e.target.value)}>
              {models()}
            </select>
          </label>
          <details>
            <summary>Compare with</summary>
            <select aria-label="Compare with" value={rival} onChange={(e) => setSecond(e.target.value)}>
              {models(model)}
            </select>
            <p className="sm soft">Both models use the style you picked. You read both drafts without knowing who wrote which.</p>
          </details>
        </div>
        <div className="foot row">
          <button className="pri" disabled={sending || missing} onClick={() => write([model])}>
            Write script
          </button>
          <button className="sec" disabled={sending || missing} onClick={() => write([model, rival])}>
            Compare two models
          </button>
        </div>
      </div>
    </Dialog>,
    document.body,
  )
}

/** One option that opens when it is chosen. */
export function Choice({ group = 'style', name, about, checked, onChoose, children }) {
  return (
    <div className={`choice ${checked ? 'on' : ''}`}>
      <label>
        <input type="radio" name={group} checked={checked} onChange={onChoose} />
        <span>
          <b className="name">{name}</b>
          <span className="soft sm">{about}</span>
        </span>
      </label>
      {checked && <div className="stack more">{children}</div>}
    </div>
  )
}
