import crypto from 'node:crypto'
import { promisify } from 'node:util'
import { config, production } from './config.js'
import { Session, User } from './db.js'
import { HttpError } from './errors.js'

const scrypt = promisify(crypto.scrypt)
const COOKIE = production ? '__Host-terry' : 'terry'
const SESSION_DAYS = 90
const MAX_FAILURES = 5
const SEEN_EVERY = 10 * 60_000
const FAILURE_WINDOW = 15 * 60_000

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex')

export function same(a, b) {
  // Hash first, so the comparison takes equally long whatever the lengths are.
  return crypto.timingSafeEqual(crypto.createHash('sha256').update(String(a)).digest(), crypto.createHash('sha256').update(String(b)).digest())
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16)
  return `${salt.toString('hex')}:${(await scrypt(password.normalize('NFKC'), salt, 64)).toString('hex')}`
}

export async function checkPassword(password, stored) {
  const [salt, hash] = stored.split(':')
  const attempt = await scrypt(password.normalize('NFKC'), Buffer.from(salt, 'hex'), 64)
  return crypto.timingSafeEqual(attempt, Buffer.from(hash, 'hex'))
}

export function validPassword(password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 200) {
    throw new HttpError(400, 'Choose a password with at least 10 characters.')
  }
  return password
}

const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: production, path: '/' }

export async function signIn(res, user) {
  const token = crypto.randomBytes(32).toString('base64url')
  const maxAge = SESSION_DAYS * 86_400_000
  await Session.create({ tokenHash: sha256(token), userId: user._id, expiresAt: new Date(Date.now() + maxAge) })
  res.cookie(COOKIE, token, { ...cookieOptions, maxAge })
}

function readToken(req) {
  const pair = (req.headers.cookie || '').split(/; */).find((c) => c.startsWith(`${COOKIE}=`))
  return pair ? pair.slice(COOKIE.length + 1) : ''
}

export async function signOut(req, res) {
  await Session.deleteOne({ tokenHash: sha256(readToken(req)) })
  res.clearCookie(COOKIE, cookieOptions)
}

export async function currentUser(req) {
  const token = readToken(req)
  if (!token) return null
  const session = await Session.findOne({ tokenHash: sha256(token), expiresAt: { $gt: new Date() } }).lean()
  const user = session && (await User.findById(session.userId).lean())
  if (!user || user.suspendedAt) return null
  if (!(Date.now() - user.lastSeenAt < SEEN_EVERY)) await User.updateOne({ _id: user._id }, { lastSeenAt: new Date() })
  return user
}

export async function requireUser(req, _res, next) {
  req.user = await currentUser(req)
  if (!req.user) throw new HttpError(401, 'Please sign in.')
  next()
}

export const SUSPENDED = 'This account is suspended. Please contact the owner of Terry.'
export const ownerOnly = (req, _res, next) => next(req.user.owner ? undefined : new HttpError(403, 'Only the owner of this Terry can do that.'))

/** Other websites must not be able to act with your cookie. */
export function sameOrigin(req, _res, next) {
  if (['GET', 'HEAD'].includes(req.method)) return next()
  const { origin } = req.headers
  if (origin && URL.canParse(origin) && new URL(origin).host === req.headers.host) return next()
  if (!origin && !production) return next()
  throw new HttpError(403, 'This request came from another website.')
}

export function requireSecret(req, _res, next) {
  if (!same(req.headers.authorization || '', `Bearer ${config.secret}`)) throw new HttpError(401, 'Wrong or missing secret')
  next()
}

const failures = new Map()

export function checkAttempts(ip) {
  const entry = failures.get(ip)
  if (entry && Date.now() - entry.since > FAILURE_WINDOW) failures.delete(ip)
  else if (entry?.count >= MAX_FAILURES) throw new HttpError(429, 'Too many wrong attempts. Try again in 15 minutes.')
}

export function countFailure(ip) {
  if (failures.size > 10_000) failures.clear()
  const entry = failures.get(ip) ?? { count: 0, since: Date.now() }
  entry.count += 1
  failures.set(ip, entry)
}

export const forgetFailures = (ip) => failures.delete(ip)
