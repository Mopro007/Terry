/** The only place that talks to terry-ai, the Python service. */
import { config, modelName, providerOf } from './config.js'
import { Settings, Usage, User } from './db.js'
import { HttpError } from './errors.js'
import { PROVIDERS, readKeys } from './keys.js'

const WAKE_LIMIT = 100_000 // a sleeping free Render service needs about a minute
const CALL_LIMIT = 280_000
const headers = { Authorization: `Bearer ${config.secret}`, 'Content-Type': 'application/json' }
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Which keys terry-ai has in its environment. They belong to the owner. null: not known yet.
let status = { reachable: false, claude: null, gemini: null, openai: null }
let checkedAt = 0
export const statusAge = () => Date.now() - checkedAt

export async function wake(limit = WAKE_LIMIT) {
  const until = Date.now() + limit
  for (;;) {
    try {
      const response = await fetch(`${config.aiUrl}/health`, { signal: AbortSignal.timeout(Math.min(30_000, limit)) })
      // While it wakes up, Render can answer with a web page of its own.
      if (response.ok && (await response.json()).ok) return
    } catch {
      /* not awake yet */
    }
    if (Date.now() > until) throw new HttpError(503, 'Terry’s AI service is not answering. Try again in a minute.')
    await pause(2000)
  }
}

export async function readStatus(limit) {
  checkedAt = Date.now()
  try {
    await wake(limit)
    const response = await fetch(`${config.aiUrl}/status`, { headers, signal: AbortSignal.timeout(15_000) })
    if (!response.ok) throw new Error(`status ${response.status}: INTERNAL_SECRET must be the same in both services`)
    status = { reachable: true, ...(await response.json()) }
  } catch (error) {
    if (status.reachable || status.claude === null) console.warn('terry-ai:', error.message)
    status = { ...status, reachable: false }
  }
  return status
}

/**
 * Whose keys pay for this person's AI, and which ones they have. `sample`: no key at all, so only examples.
 * Only the owner may use the keys in the environment. Everybody else has their own or none.
 */
export async function access(userId) {
  const [user, keys] = await Promise.all([User.findById(userId, 'owner suspendedAt').lean(), readKeys(userId)])
  const owner = user?.owner === true
  const known = !owner || status.claude !== null
  const has = Object.fromEntries(Object.keys(PROVIDERS).map((p) => [p, Boolean(keys[p] || (owner && status[p]))]))
  return { keys: { ...keys, owner }, suspended: Boolean(user?.suspendedAt), known, ...has, sample: known && !Object.values(has).some(Boolean) }
}

export const SUSPENDED = 'This account is suspended.'
export const NO_KEY = 'Terry needs your own AI key for this. Add it in Settings.'

/** Stop early without a key for this model. Sample papers are the exception: they work without one. */
export async function needKey(userId, model, isSample) {
  const has = await access(userId)
  const provider = providerOf(model)
  if (has[provider] || !has.known || (has.sample && isSample)) return
  throw new HttpError(400, `${modelName(model)} needs your own ${PROVIDERS[provider]} API key. Add it in Settings.`)
}

/** Every request that can cost money goes through here, with the keys of the person it is for. */
export async function call(userId, path, body, limit) {
  const { keys, suspended } = await access(userId)
  if (suspended) throw new HttpError(403, SUSPENDED)
  return send(path, { ...body, keys }, limit)
}

/** Without keys: only for requests that cost nothing. */
export async function send(path, body, limit = CALL_LIMIT) {
  await wake()
  let response
  try {
    response = await fetch(config.aiUrl + path, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(limit),
    })
  } catch (error) {
    console.warn(`terry-ai ${path}:`, error.message)
    throw new HttpError(502, 'The AI service stopped answering. Please try again.')
  }
  if (response.ok) return response
  const { error } = await response.json().catch(() => ({}))
  throw new HttpError(502, error || `The AI service answered with an error (${response.status}).`)
}

export async function ask(userId, path, body) {
  const { result, usage } = await (await call(userId, path, body)).json()
  await saveUsage(userId, usage)
  return result
}

const isFree = (model, settings) => settings?.geminiFree && model.startsWith('gemini-') && model !== 'gemini-4-carbon'

export async function saveUsage(userId, items = []) {
  if (!items.length) return
  const settings = await Settings.findOne({ userId }).lean()
  if (!settings) return // the account was deleted meanwhile
  await Usage.insertMany(items.map((u) => ({ ...u, userId, cost: isFree(u.model, settings) ? 0 : (u.cost ?? 0) })))
}

export async function spentThisMonth(userId) {
  const now = new Date()
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const [sum] = await Usage.aggregate([
    { $match: { userId, createdAt: { $gte: start } } },
    { $group: { _id: null, cost: { $sum: '$cost' } } },
  ])
  return sum?.cost ?? 0
}

export async function checkLimit(userId) {
  const [settings, spent] = await Promise.all([Settings.findOne({ userId }).lean(), spentThisMonth(userId)])
  if (spent >= settings.monthlyLimit) {
    throw new HttpError(402, `Terry reached your monthly AI limit of $${settings.monthlyLimit}. You can raise it in Settings.`)
  }
}
