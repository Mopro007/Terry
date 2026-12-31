/** Six-digit codes sent by email. They prove that an address belongs to the person who typed it. */
import crypto from 'node:crypto'
import { Code } from './db.js'
import { HttpError } from './errors.js'
import { hashed, sendMail } from './mail.js'

const MINUTES = 15
const TRIES = 5
const PAUSE = 60_000
const PER_EMAIL = 5 // codes a day
const PER_IP = 10
const DAY = 86_400_000

const clean = (email) => email.trim().toLowerCase()
export function validEmail(email) {
  if (typeof email !== 'string' || !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email.trim()) || email.length > 200) throw new HttpError(400, 'Enter an email address.')
  return clean(email)
}

const TEXTS = {
  signup: (code) => ['Your Terry code', `Your code for Terry is ${code}.\n\nIt works for ${MINUTES} minutes. If you did not ask for it, you can ignore this email.`],
  password: (code) => ['Change your Terry password', `Your code for a new Terry password is ${code}.\n\nIt works for ${MINUTES} minutes. If you did not ask for it, ignore this email. Your password stays the same.`],
  // Someone signs up with an address that already has an account. Only its owner learns that.
  known: (code) => ['You already have a Terry account', `Someone, probably you, tried to sign up for Terry with this email. It already has an account.\n\nPlease sign in instead. If you forgot your password, choose "Forgot your password?" and enter ${code}. It works for ${MINUTES} minutes.`],
}

/** A new code replaces the earlier one. `ip` is null for someone who is signed in. */
export async function sendCode(purpose, email, ip, known = false) {
  const since = { createdAt: { $gt: new Date(Date.now() - DAY) } }
  const mine = await Code.find({ email, ...since }, 'createdAt used').sort({ createdAt: -1 }).lean()
  if (mine[0] && !mine[0].used && Date.now() - mine[0].createdAt < PAUSE) throw new HttpError(429, 'Terry just sent a code. Wait a minute before you ask for another one.')
  if (mine.length >= PER_EMAIL || (ip && (await Code.countDocuments({ ip: hashed(ip), ...since })) >= PER_IP)) {
    throw new HttpError(429, 'You asked for too many codes today. Please try again tomorrow.')
  }
  const code = String(crypto.randomInt(1_000_000)).padStart(6, '0')
  // An account that exists gets a code for its password, whatever was asked for.
  const real = known ? 'password' : purpose
  await Code.updateMany({ email, purpose: real }, { used: true })
  const saved = await Code.create({ email, purpose: real, hash: hashed(`${email}:${real}:${code}`), ip: ip ? hashed(ip) : undefined, expiresAt: new Date(Date.now() + MINUTES * 60_000) })
  const [subject, text] = TEXTS[known && purpose === 'signup' ? 'known' : purpose](code)
  try {
    await sendMail({ kind: purpose, to: email, subject, text })
  } catch (error) {
    await Code.deleteOne({ _id: saved._id }) // so the person can try again at once
    throw error
  }
}

/** Throws unless this is the newest code. A right code works once. */
export async function useCode(purpose, email, code) {
  const wrong = new HttpError(400, 'This code is wrong or too old. Check it, or ask for a new one.')
  // The attempt counts before the comparison, so guessing in parallel doesn't help.
  const saved = await Code.findOneAndUpdate(
    { email, purpose, used: false, tries: { $lt: TRIES }, expiresAt: { $gt: new Date() } }, { $inc: { tries: 1 } }, { returnDocument: 'after' },
  ).lean()
  const typed = String(code ?? '').replace(/\s/g, '')
  if (!saved || saved.hash !== hashed(`${email}:${purpose}:${typed}`)) throw wrong
  const { modifiedCount } = await Code.updateOne({ _id: saved._id, used: false }, { used: true })
  if (!modifiedCount) throw wrong
}
