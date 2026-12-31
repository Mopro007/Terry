import { useCallback, useEffect, useRef, useState } from 'react'
import { patch, post } from './api.js'
import { useTyped } from './motion.js'
import { attempt, copy, day, Icon, length, spoken, STATUS, Terry, toast, Typed } from './ui.jsx'

const JOBS = {
  writing: { write: 'Reading the paper and writing', compare: 'Two models are reading the paper and writing', rewrite: 'Writing the new version' },
  reviewing: 'A second AI is checking the script against the paper',
}
const jobText = (job) => (job.stage === 'reviewing' ? JOBS.reviewing : (JOBS.writing[job.kind] ?? 'Working'))

/** The first paragraph is the hook. */
export function split(text) {
  const [hook, ...rest] = text.trim().split(/\n\s*\n/)
  return { hook: hook.trim(), body: rest.join('\n\n').trim() }
}

export function WriteBox({ settings, script, busy, onWrite }) {
  const [model, setModel] = useState(settings.scriptModel)
  const other = settings.models.find((m) => m.id !== model && m.provider !== settings.models.find((x) => x.id === model).provider)
  const [second, setSecond] = useState(null)
  const rival = second && second !== model ? second : other.id
  const list = (skip) =>
    settings.models
      .filter((m) => m.id !== skip)
      .map((m) => (
        <option key={m.id} value={m.id}>
          {m.name}, {m.about}
        </option>
      ))
  return (
    <div className="stack box">
      <h3>{script?.hook ? 'Write a new version' : 'Turn this into a script'}</h3>
      <label className="field">
        Model
        <select value={model} onChange={(e) => setModel(e.target.value)}>
          {list()}
        </select>
      </label>
      <div className="row">
        <button className="pri" disabled={busy} onClick={() => onWrite([model])}>
          Write script
        </button>
        <button className="sec" disabled={busy} onClick={() => onWrite([model, rival])}>
          Compare two models
        </button>
      </div>
      <details>
        <summary>Compare with</summary>
        <select aria-label="Compare with" value={rival} onChange={(e) => setSecond(e.target.value)}>
          {list(model)}
        </select>
        <p className="sm soft">You read both drafts without knowing who wrote which.</p>
      </details>
    </div>
  )
}

export default function Script({ script, onChange, onRecord }) {
  const working = script.job && !script.job.error
  const waited = useRef(false) // you saw Terry write this one, so it arrives typed
  if (working && script.job.stage === 'writing') waited.current = true
  return (
    <div className="stack">
      {working && (
        <div className="box row nowrap" role="status">
          <Terry busy />
          <div>
            <h3>
              <Typed text={jobText(script.job)} />
            </h3>
            {script.job.stage === 'writing' && <p>This takes about a minute. You can close this and come back.</p>}
          </div>
        </div>
      )}
      {script.job?.error && (
        <div className="box" role="alert">
          <h3>That didn’t work</h3>
          <p>{script.job.error}</p>
        </div>
      )}
      {script.note && <p className="sm soft">{script.note}</p>}
      {script.status === 'pick' ? <Pick script={script} onChange={onChange} /> : script.hook && <Editor script={script} arriving={waited.current} working={working} onChange={onChange} onRecord={onRecord} />}
    </div>
  )
}

function Pick({ script, onChange }) {
  const pick = (draft) =>
    attempt(async () => {
      const result = await post(`/scripts/${script.id}/pick`, { draft })
      onChange(result)
      toast(`You picked ${result.model}`)
    })
  return (
    <>
      <h2>Which one would you film?</h2>
      {script.sample && <p className="sm soft">Both drafts are the same sample until you add an AI key.</p>}
      {script.drafts.map((draft, i) => (
        <div className="stack box" key={i}>
          <div className="row sp">
            <h3>Draft {'AB'[i]}</h3>
            <span className="sm soft">{length(spoken(draft))}</span>
          </div>
          <p className="draft">{spoken(draft)}</p>
          {draft.unchecked > 0 && <p className="warn sm">{claimCount(draft.unchecked)} to check</p>}
          <div>
            <button className="pri" onClick={() => pick(i)}>
              Keep draft {'AB'[i]}
            </button>
          </div>
        </div>
      ))}
    </>
  )
}

export const claimCount = (n) => `${n} ${n === 1 ? 'claim' : 'claims'}`
export const openClaims = (script) => script.claims.filter((c) => c.problem || c.edited).length

export const author = ({ sample, model, fullText }) =>
  sample
    ? 'Sample script, because no AI key is set.'
    : `Written by ${model}${fullText === false ? ' from the abstract only, because the full paper is not available' : ''}.`

function useAutosave(script, onChange) {
  const server = spoken(script)
  const [text, setText] = useState(server)
  const [state, setState] = useState('')
  const saved = useRef(server)
  const current = useRef(server)
  current.current = text

  // A new version came from the server, not from this editor.
  if (server !== saved.current && text === saved.current) {
    saved.current = server
    setText(server)
  }

  const save = useCallback(
    async (options) => {
      const wanted = current.current
      if (wanted === saved.current || !wanted.trim()) return true
      setState('Saving')
      try {
        const result = await patch(`/scripts/${script.id}`, split(wanted), options)
        saved.current = wanted === current.current ? spoken(result) : wanted
        if (wanted === current.current) setText(spoken(result))
        onChange(result)
        setState('Saved')
        return true
      } catch (error) {
        setState(`Not saved. ${error.message}`)
        return false
      }
    },
    [script.id, onChange],
  )
  const latest = useRef(save)
  latest.current = save
  useEffect(() => {
    if (text === saved.current) return
    const timer = setTimeout(() => latest.current(), 1500)
    return () => clearTimeout(timer)
  }, [text])
  useEffect(() => {
    // Leaving the page must not lose the last words.
    const leave = () => latest.current({ keepalive: true })
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [])
  return { text, setText, state, save }
}

function Editor({ script, arriving, working, onChange, onRecord }) {
  const { text, setText, state, save } = useAutosave(script, onChange)
  const [wish, setWish] = useState('')
  const locked = working && script.job.stage === 'writing'
  const issues = script.review?.issues ?? []

  const setStatus = (status, message) =>
    attempt(async () => {
      if (!(await save())) return
      onChange(await patch(`/scripts/${script.id}`, { status }))
      toast(message)
    })
  const rewrite = (instruction) =>
    attempt(async () => {
      if (!(await save())) return
      onChange(await post(`/scripts/${script.id}/rewrite`, { instruction }))
      setWish('')
    })
  const restore = (version) =>
    attempt(async () => {
      if (!(await save())) return
      onChange(await patch(`/scripts/${script.id}`, { hook: version.hook, body: version.body }))
      toast('Older version is back')
    })

  return (
    <>
      <div className="row sp">
        <h2>Script</h2>
        <span className="sm soft">{length(text)}</span>
      </div>
      <p className="sm soft">
        {STATUS[script.status]}. {author(script)} Tap the text to edit it.
      </p>
      <Arrive text={spoken(script)} locked={locked} first={arriving}>
        <textarea id="ed" aria-label="Script" value={text} readOnly={locked} onChange={(e) => setText(e.target.value)} onBlur={() => save()} />
      </Arrive>
      <div className="row">
        {script.status === 'draft' ? (
          <button className="pri" disabled={locked} onClick={() => setStatus('approved', 'Approved. It is in the teleprompter.')}>
            Approve script
          </button>
        ) : (
          <button className="pri" onClick={async () => (await save()) && onRecord()}>
            Record
          </button>
        )}
        <button className="sec" onClick={() => copy(text)}>
          Copy script
        </button>
        <span className="sm soft" role="status">
          {state}
        </span>
      </div>

      {script.pronunciations.length > 0 && (
        <p className="sm">
          <b>Say it like this.</b> {script.pronunciations.map((p) => `${p.word}: ${p.sayItLike}`).join('. ')}.
        </p>
      )}

      <h3>Claims checked against the paper</h3>
      <div>
        {script.claims.map((claim) => (
          <Claim key={claim.sentence} {...claim} />
        ))}
        {!script.claims.length && <p className="warn">The model listed no claims, so nothing was checked.</p>}
        {script.unsourcedNumbers.length > 0 && (
          <div className="claim">
            <b>Numbers without a source</b>
            <span className="warn">{script.unsourcedNumbers.join(', ')}. Check them or cut them.</span>
          </div>
        )}
      </div>

      {script.review && (
        <>
          <h3>Second opinion{script.review.model ? ` from ${script.review.model}` : ''}</h3>
          {script.review.error ? <p className="warn">The review did not work: {script.review.error}</p> : <p>{script.review.verdict}</p>}
          <div>
            {issues.map((issue) => (
              <div className="claim" key={issue.sentence + issue.problem}>
                <b>{issue.sentence}</b>
                <span>{issue.problem}</span>
                <span className="soft">{issue.fix}</span>
              </div>
            ))}
          </div>
          {issues.length > 0 && (
            <div>
              <button className="sec" disabled={working} onClick={() => rewrite(fixAll(issues))}>
                Fix these with AI
              </button>
            </div>
          )}
        </>
      )}

      <form
        className="stack box"
        onSubmit={(e) => {
          e.preventDefault()
          if (wish.trim()) rewrite(wish)
        }}
      >
        <h3>Ask for a change</h3>
        <div className="row">
          {['Make it shorter', 'Stronger opening', 'Explain it more simply'].map((idea) => (
            <button type="button" className="sec" key={idea} disabled={working} onClick={() => rewrite(idea)}>
              {idea}
            </button>
          ))}
        </div>
        <div className="row nowrap">
          <input type="text" className="grow" aria-label="Your own change" placeholder="Or describe your own" maxLength={1000} value={wish} onChange={(e) => setWish(e.target.value)} />
          <button className="pri" disabled={working || !wish.trim()}>
            Rewrite
          </button>
        </div>
      </form>

      <Captions captions={script.captions} />

      {script.versions?.length > 0 && (
        <details>
          <summary>Older versions ({script.versions.length})</summary>
          {[...script.versions].reverse().map((v) => (
            <div className="claim" key={v.at}>
              <span className="sm soft">
                {day(v.at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                {v.model && `, by ${v.model}`}
              </span>
              <span className="draft sm">{spoken(v)}</span>
              <div>
                <button className="sec" disabled={locked} onClick={() => restore(v)}>
                  Bring this back
                </button>
              </div>
            </div>
          ))}
        </details>
      )}
    </>
  )
}

/** Types a new script over its text field. A tap shows all of it at once. */
function Arrive({ text, locked, first, children }) {
  const [armed, setArmed] = useState(first)
  const old = useRef(null) // the text from before the rewrite
  useEffect(() => {
    if (!locked) return
    old.current = text
    setArmed(true)
  }, [locked]) // eslint-disable-line
  const typing = armed && !locked && text !== old.current
  const count = useTyped(typing ? text : '', { most: 4000 })
  useEffect(() => {
    if (typing && count >= text.length) setArmed(false)
  }, [typing, count, text])
  const skip = () => typing && setArmed(false)
  return (
    <div className={`arrive ${typing ? 'typing' : ''}`} onPointerDown={skip} onFocus={skip}>
      {children}
      {typing && (
        <p aria-hidden="true">
          {text.slice(0, count)}
          <i className="caret" />
        </p>
      )}
    </div>
  )
}

const fixAll = (issues) =>
  `Fix only these problems and leave the rest as it is.\n${issues.map((i) => `- "${i.sentence}": ${i.problem} ${i.fix}`).join('\n')}`.slice(0, 1000)

const Claim = ({ sentence, quote, problem, edited }) => (
  <div className="claim checked">
    <Icon name={edited || problem ? 'close' : 'check'} className={edited || problem ? 'bad' : ''} />
    <b>{sentence}</b>
    {edited ? (
      <span className="warn">You changed or removed this sentence, so it is no longer checked.</span>
    ) : (
      <>
        {quote && <q>{quote}</q>}
        {problem && <span className="warn">{problem} Check it or cut it.</span>}
      </>
    )}
  </div>
)

const PLATFORMS = [
  ['instagram', 'Instagram'],
  ['youtube', 'YouTube Shorts'],
  ['linkedin', 'LinkedIn'],
]

function Captions({ captions }) {
  const [platform, setPlatform] = useState('instagram')
  const caption = captions?.[platform]
  if (!caption) return null
  const text = [caption.title, caption.text, caption.hashtags.join(' ')].filter(Boolean).join('\n\n')
  return (
    <>
      <h3>Caption</h3>
      <div className="chips" role="group" aria-label="Platform">
        {PLATFORMS.map(([key, name]) => (
          <button key={key} aria-pressed={platform === key} onClick={() => setPlatform(key)}>
            {name}
          </button>
        ))}
      </div>
      <p className="box draft caption">{text}</p>
      <div>
        <button className="sec" onClick={() => copy(text)}>
          Copy caption
        </button>
      </div>
    </>
  )
}
