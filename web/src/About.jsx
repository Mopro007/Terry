import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { post } from './api.js'
import { thisDevice } from './device.js'
import { Band, Ring } from './ui.jsx'

export const PLACES = [
  ['papers', 'Top papers'],
  ['scripts', 'Scripts'],
  ['teleprompter', 'Teleprompter and recording'],
  ['editor', 'Video editor'],
  ['trends', 'Trends'],
  ['account', 'Account, AI keys or settings'],
  ['other', 'Somewhere else'],
]

const STEPS = [
  ['Set up your account', 'Add your own AI key from Claude, Gemini or OpenAI, pick your field, and tell Terry how you talk. You pay the AI company for what you use. You can change all of this in Settings.'],
  ['Pick a paper', 'Once a week, Terry looks for new papers in your field. Each one gets a short brief and a score that estimates how well it would work as a video.'],
  ['Ask for a script', 'Open a paper, choose a style and a model, and Terry writes a one-minute script. It marks the claims it could not find in the paper, so check those before you approve it.'],
  ['Record yourself', 'The teleprompter scrolls your script over the camera, close to the lens, so you keep looking at your viewers.'],
  ['Edit the video', 'Terry can cut the silences and add captions, animations, a picture of the paper and free music. The video stays on your device.'],
  ['Post it', 'Save the video and copy the caption and hashtags Terry wrote. You post it yourself: Terry never posts for you.'],
]

/** With `alone`, a page of its own for people who are not in the app yet. */
export default function About({ user, alone, onSettings }) {
  const { hash } = useLocation()
  useEffect(() => {
    if (!location.hash) scrollTo(0, 0)
  }, [])
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash])
  const body = (
    <>
      <Band title="About Terry" sub="What Terry does, how to use it, and who made it" onSettings={onSettings} />
      <div className="wrap read sections">
        <section>
          <h2>What Terry is</h2>
          <p className="lead">Terry is an AI assistant for people who explain research in short videos, whatever their field.</p>
          <p>It finds new papers, helps you write the script in your own voice, and helps you record and edit the video. You choose the paper, you check the script, and it is you on camera.</p>
        </section>
        <section>
          <h2>How to use Terry</h2>
          <ol className="howto">
            {STEPS.map(([name, text]) => (
              <li key={name}>
                <b>{name}</b>
                <p>{text}</p>
              </li>
            ))}
          </ol>
          <p className="box">AI can be wrong, even when it sounds sure. Read the paper before you publish a claim about it.</p>
        </section>
        <section id="report">
          <h2>Report a problem</h2>
          {user ? (
            <ReportForm owner={user.owner} />
          ) : (
            <p>
              <Link to="/">Sign in</Link> to send a report from here. If you can’t sign in, use the contact address in the <Link to="/terms">terms</Link>.
            </p>
          )}
        </section>
        <section>
          <h2>Who made Terry</h2>
          <p>
            Hi, I’m Moe, a Python and full-stack JavaScript developer. I’m fascinated by the place where AI meets neuroscience, especially new AI inspired by how the brain works. I wanted to
            share that research in short videos, but finding the right papers, writing the scripts and editing every video by hand took too long.
          </p>
          <p>So I built Terry, my first AI project. Terry reads the papers, helps you write the script in your own voice, and helps you record and edit the video. I hope it helps you share the ideas you love.</p>
        </section>
        <section>
          <h2>Terms and conditions</h2>
          <p>The rules for using Terry, and how to reach the owner.</p>
          <div>
            <Link className="sec button" to="/terms">
              Read the terms
            </Link>
          </div>
        </section>
      </div>
    </>
  )
  if (!alone) return body
  return (
    <main className="page">
      <div id="note">
        <Link to="/">Go to Terry</Link>
      </div>
      {body}
    </main>
  )
}

function ReportForm({ owner }) {
  const [text, setText] = useState('')
  const [place, setPlace] = useState('')
  const [state, setState] = useState('') // '', 'sending' or 'sent'
  const [error, setError] = useState('')
  const [device] = useState(thisDevice)
  const send = async (event) => {
    event.preventDefault()
    setState('sending')
    setError('')
    try {
      await post('/reports', { text, place, device })
      setText('')
      setPlace('')
      setState('sent')
    } catch (e) {
      setError(e.message)
      setState('')
    }
  }
  if (state === 'sent') {
    return (
      <div className="box stack" role="status">
        <p>
          <b>Thank you. Your report has arrived.</b> Moe may write to your account’s email address with a question about it.
        </p>
        <div>
          <button className="sec" onClick={() => setState('')}>
            Report something else
          </button>
        </div>
      </div>
    )
  }
  return (
    <form className="stack report" onSubmit={send}>
      <p>Tell us about anything that is broken, shows an error or doesn’t work the way you expected.</p>
      <label className="field">
        Where did it happen?
        <select required value={place} onChange={(e) => setPlace(e.target.value)}>
          <option value="" disabled>
            Choose a part of Terry
          </option>
          {PLACES.map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        What went wrong?
        <textarea required minLength={10} maxLength={4000} rows={5} value={text} onChange={(e) => setText(e.target.value)} />
        <span className="soft sm">Say what you did, what you expected, and what happened instead. Copy any error message. Please leave out passwords and AI keys.</span>
      </label>
      <p className="soft sm">Sent with your report: your account’s email address and this device ({device}). Only the developer can read it.</p>
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
      <div className="row">
        <button className="pri" disabled={state === 'sending'}>
          {state === 'sending' && <Ring />}
          {state === 'sending' ? 'Sending' : 'Send report'}
        </button>
        {owner && (
          <Link className="sec button" to="/reports">
            Read the reports
          </Link>
        )}
      </div>
    </form>
  )
}
