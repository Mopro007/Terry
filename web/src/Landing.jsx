import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { deviceOf, insideApp, install, useInstall } from './install.js'
import './landing.css'
import { calm } from './motion.js'
import { attempt, copy, Edge, Icon, Terry, Typed } from './ui.jsx'

const HELLO = 'I read the papers. You tell the story.'

/** Pages in the footer. Each one must be open to people without an account. */
const LINKS = [
  ['/about', 'About'],
  ['/terms', 'Terms'],
  ['/sign-in', 'Sign in'],
]

const WHO = [
  ['Researchers', 'Show people what is new in your field, with a source for every claim.'],
  ['Science creators', 'Get the papers worth filming every week, already rated for you.'],
  ['Teachers and students', 'Explain new work out loud, from a script you can check line by line.'],
  ['Professionals', 'Keep up with your field, and share what you learn in one minute.'],
]

const NEEDS = [
  ['iPhone or iPad', 'iOS 26 or newer. Older versions can’t edit videos.'],
  ['Android', 'Chrome 123 or newer.'],
  ['Computer', 'Chrome or Edge 123 or newer, or Safari 26 on a Mac.'],
  ['Camera and microphone', 'Only to record. Your videos stay on your device.'],
  ['Internet', 'Approved scripts also open in the teleprompter without it.'],
  ['An AI key', 'From Claude, Gemini or OpenAI. Gemini has a free tier. You pay the AI company for what you use, and Terry itself is free for now.'],
]

const Share = () => (
  <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 15V3M8 7l4-4 4 4M8 11H6v10h12V11h-2" />
  </svg>
)
const DEVICES = [
  ['iphone', 'iPhone', 'Safari', [<>Tap <b>Share</b> <Share />. If you don’t see it, tap <b>•••</b> first.</>, <>Tap <b>Add to Home Screen</b>. It can be further down the list.</>, <>Leave <b>Open as Web App</b> on, and tap <b>Add</b>.</>]],
  ['android', 'Android', 'Chrome', [<>Tap the menu <b>⋮</b> at the top.</>, <>Tap <b>Install app</b>, or <b>Add to Home screen</b> and then <b>Install</b>.</>]],
  ['computer', 'Computer', 'Chrome or Edge', [<>Click the install icon at the end of the address bar.</>, <>Click <b>Install</b>.</>, <>On a Mac with Safari, choose <b>File</b>, then <b>Add to Dock</b>.</>]],
]

/** What people see at Terry's address before they have an account. */
export default function Landing() {
  const state = useInstall()
  const steps = useRef()
  const start = () => {
    if (state === 'ready') return attempt(install)
    steps.current.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' })
  }
  return (
    <div className="landing">
      <header className="sun">
        <div className="mid head">
          <b>Terry</b>
          <Link className="button" to="/sign-in">
            Sign in
          </Link>
        </div>
        <div className="mid hero">
          <div>
            <h1 aria-label={HELLO}>
              <Typed text={HELLO} pace={45} most={2000} />
            </h1>
            <p className="lead">Terry finds new research in your field and helps you turn it into a one-minute video.</p>
            <div className="row">
              <button className="go" onClick={start}>
                Install Terry
              </button>
              <Link className="button txt" to="/sign-up">
                Use it in the browser
              </Link>
            </div>
          </div>
          <Terry />
        </div>
      </header>
      <Edge />

      <main>
        <section className="mid what">
          <h2>
            Terry is a <mark>reading partner</mark> for people who make videos about research.
          </h2>
          <p className="lead">
            It reads new papers and picks the ones worth filming. It writes the script with a source for every claim, holds the text while you record, and edits the
            video. You choose the field, and you check every word.
          </p>
        </section>

        <section className="mid does" aria-label="What Terry does">
          <Step title="It finds" text="Every week Terry reads the new papers in your field and scores how well each one would work as a video.">
            <Finds />
          </Step>
          <Step title="It writes" text="Pick a paper and get a one-minute script in your voice. Every claim comes with its place in the paper.">
            <Writes />
          </Step>
          <Step title="You record" text="The script scrolls over the camera, so you can read it and still look at your viewers.">
            <Records />
          </Step>
          <Step title="It edits" text="Terry cuts the silences and adds captions, animations, a picture of the paper and music. No other app needed.">
            <Edits />
          </Step>
          <p className="sm soft">The example uses a famous paper: Watson and Crick, 1953. The score is made up.</p>
        </section>

        <section className="mid who">
          <h2>Who it helps</h2>
          <dl>
            {WHO.map(([name, how]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{how}</dd>
              </div>
            ))}
          </dl>
        </section>
      </main>

      <section className="sun get" ref={steps} aria-labelledby="get">
        <div className="mid">
          <h2 id="get">Install Terry</h2>
          <Install state={state} />
          <div className="needs">
            <h3>What you need</h3>
            <dl>
              {NEEDS.map(([name, what]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{what}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>
      <footer className="mid">
        <span>Terry, beta version</span>
        {LINKS.map(([to, name]) => (
          <Link key={to} to={to}>
            {name}
          </Link>
        ))}
      </footer>
    </div>
  )
}

function Install({ state }) {
  const [mine] = useState(() => deviceOf(navigator))
  const [device, setDevice] = useState(mine)
  const inside = insideApp(navigator)
  const [, , browser, steps] = DEVICES.find(([id]) => id === device)
  return (
    <div className="how">
      <p>Terry is a web app. It installs from this page, without an app store, and opens from your home screen like any other app.</p>
      <div className="seg" role="group" aria-label="Your device">
        {DEVICES.map(([id, name]) => (
          <button key={id} aria-pressed={device === id} onClick={() => setDevice(id)}>
            {name}
          </button>
        ))}
      </div>
      {device !== mine ? (
        <Steps first={<>Open <b>{location.host}</b> in {browser} on that device.</>} steps={steps} />
      ) : state === 'done' ? (
        <p className="lead" role="status">
          Terry is installed. Open it from your {mine === 'computer' ? 'apps' : 'home screen'} and create your account there.
        </p>
      ) : inside ? (
        <>
          <p>
            You are in the browser of {inside}, which can’t install apps. Copy the address and open it in {browser}.
          </p>
          <button className="go" onClick={() => copy(location.origin)}>
            Copy the address
          </button>
        </>
      ) : state === 'ready' ? (
        <button className="go" onClick={() => attempt(install)}>
          Install Terry
        </button>
      ) : (
        <Steps first={<>Open this page in {browser}, if you are not there already.</>} steps={steps} />
      )}
    </div>
  )
}

const Steps = ({ first, steps }) => (
  <ol key={steps.length}>
    {[first, ...steps].map((step, i) => (
      <li key={i}>
        <span>{step}</span>
      </li>
    ))}
  </ol>
)

const Step = ({ title, text, children }) => (
  <div className="step">
    <div>
      <h2>{title}</h2>
      <p className="lead">{text}</p>
    </div>
    <div className="demo" aria-hidden="true">
      {children}
    </div>
  </div>
)

// Four small pictures of Terry at work, all with the same paper.
const Finds = () => (
  <div className="d-finds">
    <b className="score">94</b>
    <div>
      <h3>Molecular Structure of Nucleic Acids</h3>
      <p>DNA has two strands, and each one holds what you need to rebuild the other.</p>
    </div>
  </div>
)
const Writes = () => (
  <div className="d-writes">
    <p className="lead">
      The most famous line in biology sounds like an afterthought. <mark>Two scientists had just seen how life copies itself.</mark>
    </p>
    <p className="source">
      <Icon name="check" />
      <span>“It has not escaped our notice that the specific pairing we have postulated immediately suggests a possible copying mechanism for the genetic material.”</span>
    </p>
  </div>
)
const Records = () => (
  <div className="d-records">
    <p>The most famous line in biology sounds like an afterthought. Two scientists had just seen how life copies itself. They gave it one quiet sentence.</p>
    <i />
  </div>
)
const CLIPS = [
  [5, 9, 14, 8, 12, 6],
  [7, 13, 10, 15, 6],
  [6, 11, 8, 14, 9, 12, 5],
]
const Edits = () => (
  <div className="d-edits">
    <p>
      how life <mark>copies</mark> itself
    </p>
    <div>
      {CLIPS.map((bars, i) => (
        <span key={i} style={{ '--n': bars.length }}>
          {bars.map((height, j) => (
            <i key={j} style={{ height: height * 3 }} />
          ))}
        </span>
      ))}
    </div>
  </div>
)
