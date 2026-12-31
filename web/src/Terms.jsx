import { useEffect } from 'react'
import { Link } from 'react-router'
import { DISCLAIMER, TERMS, VERSION } from './terms.js'
import { day, Edge } from './ui.jsx'

export const Disclaimer = () => (
  <ul className="plain">
    {DISCLAIMER.map((text) => (
      <li key={text}>{text}</li>
    ))}
  </ul>
)

export const TermsText = () =>
  TERMS.map(([title, texts]) => (
    <section key={title}>
      <h3>{title}</h3>
      {texts.map((text) => (
        <p key={text}>{text}</p>
      ))}
    </section>
  ))

/** Open to everyone, at /terms. */
export default function Terms() {
  useEffect(() => scrollTo(0, 0), [])
  return (
    <>
      <header className="band">
        <div className="inner">
          <h1>Terms of use</h1>
          <p className="sub">Version of {day(VERSION, { day: 'numeric', month: 'long', year: 'numeric' })}</p>
        </div>
      </header>
      <Edge />
      <main className="wrap reading">
        <section>
          <h2>Before you start</h2>
          <Disclaimer />
        </section>
        <TermsText />
        <p>
          <Link to="/">Open Terry</Link>
        </p>
      </main>
    </>
  )
}
