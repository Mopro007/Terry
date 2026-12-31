import { useState } from 'react'
import { useNavigate } from 'react-router'
import { patch, post, useData } from './api.js'
import Chat from './Chat.jsx'
import Script, { WriteBox } from './Script.jsx'
import { AREAS, attempt, Close, day, Dialog, Dot, Loading, Problem, Rate, toast, usedParts } from './ui.jsx'
import WriteDialog from './WriteDialog.jsx'

const PANES = [
  ['brief', 'Brief'],
  ['script', 'Script'],
  ['chat', 'Chat'],
]
const busy = (script) => Boolean(script?.job && !script.job.error)

export default function PaperDialog({ id, pane, onPane, onClose }) {
  const navigate = useNavigate()
  const { data, error, reload, setData } = useData(`/papers/${id}`, (d) => (busy(d.script) ? 2500 : 0))
  const settings = useData('/settings')
  const [choosing, setChoosing] = useState(false)
  const paper = data?.paper
  const setScript = (script) => setData((d) => ({ ...d, script }))
  const hide = (key) => (pane === key ? '' : 'hide')

  const write = (models, style) =>
    attempt(async () => {
      setScript(await post(`/papers/${id}/scripts`, { models, style }))
      settings.setData((s) => ({ ...s, scriptStyle: style.id, ownStructure: style.structure ?? s.ownStructure }))
      setChoosing(false)
      onPane('script')
    })
  const rate = (rating) => {
    setData((d) => ({ ...d, paper: { ...d.paper, rating } }))
    attempt(() => patch(`/papers/${id}`, { rating }))
  }
  const dismiss = () =>
    attempt(async () => {
      await patch(`/papers/${id}`, { dismissed: true })
      toast('Removed from your list')
      onClose()
    })
  const writeBox = settings.data && <WriteBox script={data?.script} busy={busy(data?.script)} onStart={() => setChoosing(true)} />

  return (
    <Dialog id="pd" label="Paper" onClose={onClose}>
      <div className="dlg">
        <div className="dh">
          <div className="row top-row">
            <div>
              {paper && (
                <p className="state">
                  <Dot area={paper.area} />
                  {AREAS[paper.area] ?? 'Other'}, score {paper.total}
                </p>
              )}
              <h2>{paper?.title ?? 'Paper'}</h2>
            </div>
            <Close onClick={onClose} />
          </div>
          <div className="seg">
            {PANES.map(([key, name]) => (
              <button key={key} aria-pressed={pane === key} onClick={() => onPane(key)}>
                {name}
              </button>
            ))}
          </div>
        </div>
        <div className="db">
          {error && !data && <Problem error={error} onRetry={reload} />}
          {!data && !error && <Loading>Opening the paper</Loading>}
          {data && (
            <div className="panes">
              <div className={`left ${pane === 'chat' ? 'hide' : ''}`}>
                <div className={hide('brief')}>
                  <Brief paper={paper} settings={settings.data} onRate={rate} />
                  {writeBox}
                  <button className="txt" onClick={dismiss}>
                    Remove from my list
                  </button>
                </div>
                <div className={hide('script')}>
                  {data.script && (data.script.hook || data.script.drafts.length || data.script.job) ? (
                    <Script script={data.script} onChange={setScript} onRecord={() => navigate(`/teleprompter?script=${data.script.id}`)} />
                  ) : (
                    <p>No script yet. Terry writes one only when you ask.</p>
                  )}
                  {writeBox}
                </div>
              </div>
              <div className={`cwrap ${hide('chat')}`}>
                <Chat paperId={id} messages={data.chat} hasScript={Boolean(data.script?.hook)} onChange={(update) => setData((d) => ({ ...d, ...update }))} />
              </div>
            </div>
          )}
        </div>
      </div>
      {choosing && <WriteDialog settings={settings.data} script={data?.script} onWrite={write} onClose={() => setChoosing(false)} />}
    </Dialog>
  )
}

function Brief({ paper, settings, onRate }) {
  const weights = settings?.weights ?? { appeal: 1, relevance: 1, buzz: 1, citations: 0 }
  return (
    <div className="stack">
      <p className="lead">{paper.brief}</p>
      <div className="bar3">
        {usedParts(paper.parts, weights).map(([key, name]) => (
          <div key={key}>
            {name}
            <span>
              <i style={{ width: `${paper.parts[key]}%` }} />
            </span>
            <b>{paper.parts[key]}</b>
          </div>
        ))}
      </div>
      <div className="about">
        <h3>Why this score</h3>
        <p>
          {paper.appealReason} {paper.relevanceReason}
        </p>
      </div>
      <p className="soft sm">
        {paper.authors.join(', ')}
        {paper.moreAuthors > 0 && ` and ${paper.moreAuthors} more`}. {paper.publishedAt && `${day(paper.publishedAt, { day: 'numeric', month: 'long', year: 'numeric' })}. `}
        {paper.upvotes > 0 && `${paper.upvotes} upvotes on Hugging Face. `}
        {paper.hackerNews > 0 && `${paper.hackerNews} points and comments on Hacker News. `}
        {paper.citations > 0 && `Cited ${paper.citations} times. `}
        <a href={paper.url} target="_blank" rel="noreferrer">
          Read the paper
        </a>
      </p>
      <details>
        <summary>Abstract</summary>
        <p>{paper.abstract}</p>
      </details>
      <Rate value={paper.rating} onRate={onRate} />
    </div>
  )
}
