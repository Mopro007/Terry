import { useState } from 'react'
import { put } from './api.js'
import { attempt, Ring } from './ui.jsx'
import { Choice } from './WriteDialog.jsx'

const OWN = 'own'
const MAX_FIELD = 600
const MAX_ABOUT = 1500
const MAX_SAMPLE = 5000

const capital = (s) => s[0].toUpperCase() + s.slice(1)

/** What the field covers: its parts and some of the topics. */
const Covers = ({ field }) => (
  <>
    <ul className="sm">
      {field.areas.map((name) => (
        <li key={name}>{name}</li>
      ))}
    </ul>
    <p className="soft sm">{capital(field.topics.join(', '))}, and more.</p>
  </>
)

/** Choose a ready field, or describe one. `settings` is the answer of GET /settings, and `onDone` gets the new one. */
export function FieldForm({ settings, current, button, onDone }) {
  const mine = settings.field.id === OWN
  const [chosen, setChosen] = useState(current ? settings.field.id : '')
  const [text, setText] = useState(settings.field.description)
  const [ready, setReady] = useState(null) // the new settings, once Terry understood an own field
  const [busy, setBusy] = useState(false)
  const own = chosen === OWN
  const save = async () => {
    setBusy(true)
    await attempt(async () => {
      const next = await put('/field', own ? { id: OWN, description: text } : { id: chosen })
      if (own) setReady(next)
      else await onDone(next)
    })
    setBusy(false)
  }
  if (ready) {
    return (
      <div className="stack" role="status">
        <h3>{ready.field.name}</h3>
        <p>Terry understood your field like this. It has three parts:</p>
        <Covers field={ready.field} />
        <p className="soft sm">It looks for words such as {ready.keywords.slice(0, 6).join(', ')}. You can change them later in Settings.</p>
        {ready.field.thin && <p className="warn">Terry’s sources have few papers about this. Some weeks may bring only a few, or none.</p>}
        <div className="row">
          <button className="pri" onClick={() => onDone(ready)}>
            That’s my field
          </button>
          <button className="sec" onClick={() => setReady(null)}>
            Change it
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className="stack">
      <div className="styles" role="radiogroup" aria-label="Your field">
        {settings.fields.map((field) => (
          <Choice key={field.id} group="field" name={field.name} about={field.about} checked={chosen === field.id} onChoose={() => setChosen(field.id)}>
            <Covers field={field} />
          </Choice>
        ))}
        <Choice group="field" name={mine ? settings.field.name : 'Something else'} about="Describe your field in your own words." checked={own} onChoose={() => setChosen(OWN)}>
          <textarea
            aria-label="Your field" rows={4} maxLength={MAX_FIELD} value={text} onChange={(e) => setText(e.target.value)}
            placeholder="For example: life in the deep sea, like glowing fish, coral and hot vents"
          />
          <p className="soft sm">Terry sets it up with your AI key, for less than a cent. It knows most about science, medicine, technology and economics.</p>
        </Choice>
      </div>
      <div>
        <button className="pri" disabled={busy || !chosen || (own && !text.trim())} onClick={save}>
          {busy && <Ring />}
          {busy && own ? 'Setting up your field' : button}
        </button>
      </div>
    </div>
  )
}

/** How someone talks, in their own words, as a sample, or both. */
export function VoiceForm({ settings, button, onDone, children }) {
  const [about, setAbout] = useState(settings.voice?.about ?? '')
  const [sample, setSample] = useState(settings.voice?.sample ?? '')
  const [busy, setBusy] = useState(false)
  const save = async (voice) => {
    setBusy(true)
    await attempt(async () => onDone(await put('/voice', voice)))
    setBusy(false)
  }
  return (
    <div className="stack">
      <label className="field">
        How do you talk?
        <textarea
          rows={4} maxLength={MAX_ABOUT} value={about} onChange={(e) => setAbout(e.target.value)}
          placeholder="For example: I’m a nurse. I talk calmly, use short sentences, and make a dry joke now and then. I never say “game changer”."
        />
      </label>
      <label className="field">
        Or paste something you said or wrote
        <textarea rows={6} maxLength={MAX_SAMPLE} value={sample} onChange={(e) => setSample(e.target.value)} placeholder="The words of a video or a voice message, a post, or a script you like" />
        <span className="soft sm">In English, at least a few sentences. Terry learns the rhythm and the words from it, and never repeats what it says.</span>
      </label>
      <div className="row">
        <button className="pri" disabled={busy || !(about.trim() || sample.trim() || settings.voice)} onClick={() => save({ about, sample })}>
          {busy && <Ring />}
          {button}
        </button>
        {children?.(save, busy)}
      </div>
    </div>
  )
}

/** Two of the steps in Onboarding.jsx. */
export const FieldStep = ({ settings, onDone }) => (
  <>
    <h2>What do you make videos about?</h2>
    <p>Terry looks for new papers in this field every week. You can change it later in Settings.</p>
    <FieldForm settings={settings} button="Continue" onDone={onDone} />
  </>
)

export const VoiceStep = ({ settings, onDone }) => (
  <>
    <h2>How should your scripts sound?</h2>
    <p>Like you. Describe how you talk, paste a sample, or do both.</p>
    <VoiceForm settings={settings} button="Continue" onDone={onDone}>
      {(save, busy) => (
        <button className="txt" disabled={busy} onClick={() => save({ about: '', sample: '' })}>
          Skip, use a plain and friendly voice
        </button>
      )}
    </VoiceForm>
  </>
)
