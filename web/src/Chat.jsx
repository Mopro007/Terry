import { useEffect, useRef, useState } from 'react'
import { ask, del, post } from './api.js'
import { attempt, Ring, spoken, toast, Typed } from './ui.jsx'

const IDEAS = ['Explain it simply', 'What are the limits?']

export default function Chat({ paperId, messages, hasScript, onChange }) {
  const [question, setQuestion] = useState('')
  const [live, setLive] = useState(null) // the answer while it arrives
  const end = useRef()
  const count = messages.length
  useEffect(() => {
    if (live) end.current.scrollIntoView({ block: 'nearest' })
  }, [live, count])

  async function send(text) {
    setQuestion('')
    setLive({ question: text, answer: '', working: 'Reading the paper' })
    try {
      let failed
      await ask(paperId, text, (event) => {
        if (event.type === 'text') setLive((l) => ({ ...l, answer: l.answer + event.text, working: '' }))
        if (event.type === 'tool') setLive((l) => ({ ...l, working: event.label }))
        if (event.type === 'error') failed = event.message
        if (event.type === 'saved') onChange({ chat: event.messages })
      })
      if (failed) throw new Error(failed)
    } catch (error) {
      setQuestion(text)
      toast(error.message)
    }
    setLive(null)
  }

  const decide = (message, accept) =>
    attempt(async () => {
      const { script, chat } = await post(`/papers/${paperId}/chat/${message._id}/decision`, { accept })
      onChange(accept ? { script, chat } : { chat })
      if (accept) toast('Your script is changed. The old version is saved.')
    })
  const clear = () =>
    attempt(async () => {
      await del(`/papers/${paperId}/chat`)
      onChange({ chat: [] })
    })

  return (
    <div className="chat">
      <div className="row sp">
        <h3>Ask about this paper</h3>
        {count > 0 && !live && (
          <button className="txt" onClick={clear}>
            Clear
          </button>
        )}
      </div>
      {!count && !live && <p className="soft">Claude has the paper open and can suggest changes to your script. You decide what gets used.</p>}
      {messages.map((m) => (
        <div key={m._id} className={`msg ${m.role === 'user' ? 'me' : ''}`}>
          {m.content}
          {m.proposal && (
            <div className="proposal stack">
              <b>{m.proposal.reason}</b>
              <span className="sm">{spoken(m.proposal)}</span>
              {m.decision ? (
                <b>{m.decision === 'accepted' ? 'Added to your script' : 'Kept yours'}</b>
              ) : (
                <span className="row">
                  <button className="pri" onClick={() => decide(m, true)}>
                    Use this version
                  </button>
                  <button className="txt" onClick={() => decide(m, false)}>
                    Keep mine
                  </button>
                </span>
              )}
            </div>
          )}
        </div>
      ))}
      {live && (
        <>
          <div className="msg me">{live.question}</div>
          <div className="msg" role="status">
            {live.answer && <Typed text={live.answer} most={600} />}
            {live.working && (
              <span className="soft working">
                <Ring /> {live.working}
              </span>
            )}
          </div>
        </>
      )}
      {!live && (
        <div className="row">
          {[...IDEAS, ...(hasScript ? ['Suggest a stronger opening'] : [])].map((idea) => (
            <button className="sec" key={idea} onClick={() => send(idea)}>
              {idea}
            </button>
          ))}
        </div>
      )}
      <form
        className="row nowrap"
        ref={end}
        onSubmit={(e) => {
          e.preventDefault()
          if (question.trim() && !live) send(question.trim())
        }}
      >
        <input type="text" className="grow" aria-label="Your question" placeholder="Ask a question" autoComplete="off" maxLength={4000} value={question} onChange={(e) => setQuestion(e.target.value)} />
        <button className="pri" disabled={Boolean(live)}>
          Send
        </button>
      </form>
    </div>
  )
}
