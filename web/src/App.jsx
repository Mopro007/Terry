import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { Navigate, NavLink, Route, Routes, useLocation, useSearchParams } from 'react-router'
import About from './About.jsx'
import { get } from './api.js'
import { dropDraft } from './edit/draft.js'
import Dashboard from './Dashboard.jsx'
import { isApp } from './install.js'
import Landing from './Landing.jsx'
import Login from './Login.jsx'
import { clearSaved, isKnownDevice, isNewPerson, savedScripts } from './offline.js'
import Onboarding from './Onboarding.jsx'
import PaperDialog from './PaperDialog.jsx'
import Papers from './Papers.jsx'
import Reports from './Reports.jsx'
import Scripts from './Scripts.jsx'
import Settings from './Settings.jsx'
import Teleprompter from './Teleprompter.jsx'
import Terms from './Terms.jsx'
import Trends from './Trends.jsx'
import { leave } from './motion.js'
import { Icon, Loading, Terry as Face, Toast } from './ui.jsx'

const Admin = lazy(() => import('./Admin.jsx')) // only the owner needs it
const RecordTest = lazy(() => import('./RecordTest.jsx'))
const TABS = [
  ['/', 'papers', 'Top papers'],
  ['/scripts', 'scripts', 'Scripts'],
  ['/teleprompter', 'teleprompter', 'Teleprompter'],
  ['/trends', 'trends', 'Trends'],
  ['/dashboard', 'account', 'Dashboard'],
]

export default function App() {
  return (
    <>
      <Routes>
        {/* Open to everyone, so any phone can be tested without an account. */}
        <Route
          path="/record-test"
          element={
            <Suspense>
              <RecordTest />
            </Suspense>
          }
        />
        <Route path="/terms" element={<Terms />} />
        <Route path="*" element={<Terry />} />
      </Routes>
      <Toast />
    </>
  )
}

/** Scripts and an unsaved take on this device belong to one person. */
function forgetDevice() {
  clearSaved()
  dropDraft()
}

function Terry() {
  const { pathname } = useLocation()
  const [session, setSession] = useState(null)
  const [slow, setSlow] = useState(false)
  // Terry's address in a browser. The installed app goes straight to signing up or in.
  const front = pathname === '/' && !isApp()
  const load = useCallback(async () => {
    try {
      const next = await get('/session')
      if (next.user && isNewPerson(next.user.email)) forgetDevice()
      setSession(next)
    } catch {
      setSession({ offline: true })
    }
  }, [])

  useEffect(() => {
    load()
    const timer = setTimeout(() => setSlow(true), 2500)
    const signedOut = () => load()
    window.addEventListener('terry:signed-out', signedOut)
    window.addEventListener('online', load)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('terry:signed-out', signedOut)
      window.removeEventListener('online', load)
    }
  }, [load])

  // Opening the app wakes up the AI service. Ask again until it has said which keys it has.
  const unsure = session?.user && session.ai.checking
  useEffect(() => {
    if (!unsure) return
    const timer = setTimeout(load, 4000)
    return () => clearTimeout(timer)
  }, [unsure, session, load])

  // New visitors see the page at once, before the session answers. People who used Terry here wait for their papers.
  if (front && (!session || session.offline) && !isKnownDevice()) return <Landing />
  if (!session) {
    return (
      <main className="wait">
        <Loading>{slow ? 'Terry is waking up. This can take a minute.' : 'Opening Terry'}</Loading>
      </main>
    )
  }
  if (session.offline) return <Offline onRetry={load} />
  // Readable without an account. Someone who is stuck in the sign-up steps can also report a problem here.
  if (pathname === '/about' && (!session.user || session.step)) return <About user={session.user} alone />
  if (!session.user && !session.needsSetup && front) return <Landing />
  // The first time somebody opens the installed app, it asks them to sign up.
  if (!session.user && pathname === '/' && session.signup && !isKnownDevice()) return <Navigate to="/sign-up" replace />
  if (!session.user) return <Login session={session} onDone={load} />
  const signedOut = () => {
    forgetDevice()
    load()
  }
  if (session.step) return <Onboarding session={session} onDone={load} onSignOut={signedOut} />
  return <SignedIn session={session} onChange={load} onSignOut={signedOut} />
}

function Offline({ onRetry }) {
  return (
    <>
      <div id="note">
        No connection to Terry. <button onClick={onRetry}>Try again</button>
      </div>
      <Teleprompter offline={savedScripts()} />
    </>
  )
}

function SignedIn({ session, onChange, onSignOut }) {
  const [params, setParams] = useSearchParams()
  const { pathname } = useLocation()
  const [version, setVersion] = useState(0) // grows when a dialog may have changed the page below
  const paper = params.get('paper')
  const settings = params.has('settings')
  const open = (next) => setParams(next, { preventScrollReset: true })
  const close = () =>
    leave(() => {
      setParams({}, { replace: true, preventScrollReset: true })
      setVersion((v) => v + 1)
    })
  const page = {
    version,
    onOpen: (id, pane = 'brief') => open({ paper: id, pane }),
    onSettings: () => open({ settings: '1' }),
  }
  return (
    <>
      <div className="app">
        {session.ai.sample && (
          <div id="note">
            No AI key yet. <button onClick={page.onSettings}>Add your AI key</button> to get real papers.
          </div>
        )}
        <main className="page" key={pathname}>
          <Routes>
            <Route path="/" element={<Papers {...page} />} />
            <Route path="/scripts" element={<Scripts {...page} />} />
            <Route path="/teleprompter" element={<Teleprompter {...page} />} />
            <Route path="/trends" element={<Trends {...page} />} />
            <Route path="/dashboard" element={<Dashboard {...page} onSignOut={onSignOut} />} />
            {session.user.owner && (
              <Route
                path="/admin"
                element={
                  <Suspense fallback={<Loading />}>
                    <Admin {...page} />
                  </Suspense>
                }
              />
            )}
            <Route path="/about" element={<About {...page} user={session.user} />} />
            {session.user.owner && <Route path="/reports" element={<Reports {...page} />} />}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
      <nav aria-label="Main">
        <h2 className="brand">
          <Face />
          Terry
        </h2>
        {TABS.map(([to, icon, name]) => (
          <NavLink key={to} to={to} end>
            <Icon name={icon} />
            <span>{name}</span>
          </NavLink>
        ))}
        {/* On a phone the bar has no room for a fifth tab, so there the link is in Settings. */}
        {session.user.owner && (
          <NavLink to="/admin" className="hide">
            <Icon name="admin" />
            <span>Admin</span>
          </NavLink>
        )}
        {/* On a phone the bar has no room for it, so Settings links to it. */}
        <NavLink className="desk" to="/about">
          <Icon name="about" />
          <span>About</span>
        </NavLink>
      </nav>
      {paper && (
        <PaperDialog
          key={paper}
          id={paper}
          pane={params.get('pane') ?? 'brief'}
          onPane={(pane) => setParams({ paper, pane }, { replace: true, preventScrollReset: true })}
          onClose={close}
        />
      )}
      {settings && <Settings session={session} onClose={close} onKeys={onChange} onSignOut={onSignOut} />}
    </>
  )
}
