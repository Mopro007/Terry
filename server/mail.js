/**
 * Terry's emails: plain text, sent through a small Google Apps Script (scripts/mail.gs) in the owner's Gmail account.
 * Render's free plan blocks the usual mail ports, and other email services want a domain of our own.
 */
import crypto from 'node:crypto'
import { config, production } from './config.js'
import { Mail } from './db.js'
import { HttpError } from './errors.js'

// Gmail sends to about 100 people a day. Each kind has its own share, so a flood of sign-ups can't block password emails.
const CAPS = { signup: 50, password: 25, report: 15 }
const DAY = 86_400_000
const LIMIT = 30_000

export const mailReady = () => !production || Boolean(config.mailUrl && config.mailSecret)
export const hashed = (text) => crypto.createHmac('sha256', config.secret).update(String(text)).digest('hex')

/** Rejects if the email could not be sent. `kind` is one of CAPS. */
export async function sendMail({ kind, to, subject, text }) {
  if (!(kind in CAPS)) throw new Error(`Unknown kind of email: ${kind}`)
  if (!mailReady()) throw new HttpError(503, 'Terry can’t send emails yet. Please try again another day.')
  // Counted before sending, so several requests at once can't slip past the cap.
  const { _id } = await Mail.create({ kind, to: hashed(to) })
  if ((await Mail.countDocuments({ kind, createdAt: { $gt: new Date(Date.now() - DAY) } })) > CAPS[kind]) {
    await Mail.deleteOne({ _id })
    throw new HttpError(429, 'Terry has sent all its emails for today. Please try again tomorrow.')
  }
  if (!config.mailUrl) return console.log(`Email to ${to}: ${subject}\n${text}`) // development only
  try {
    const response = await fetch(config.mailUrl, {
      method: 'POST',
      // The script answers with a redirect to its result. fetch follows it.
      body: JSON.stringify({ secret: config.mailSecret, to, subject, text }),
      signal: AbortSignal.timeout(LIMIT),
    })
    // Apps Script answers 200 with a web page when something is wrong, so only this counts.
    const { ok, error } = await response.json()
    if (!ok) throw new Error(error)
  } catch (error) {
    console.error('Email failed:', error.message)
    throw new HttpError(502, 'The email could not be sent. Please try again in a few minutes.')
  }
}
