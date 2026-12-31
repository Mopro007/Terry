/**
 * What a new person has to finish before Terry opens, in order. Their email is checked before the account exists.
 * To add a step: one entry here, one screen in web/src/Onboarding.jsx, and its route above the gate in routes.js.
 */
import { VERSION } from '../web/src/terms.js'
import * as ai from './ai.js'
import { Settings } from './db.js'
import { HttpError } from './errors.js'

export const STEPS = [
  { id: 'key', done: (_user, access) => !access.sample },
  { id: 'field', done: (_user, _access, settings) => Boolean(settings.field) },
  { id: 'voice', done: (_user, _access, settings) => Boolean(settings.voice) },
  { id: 'terms', done: (user) => user.terms?.version === VERSION },
]

/** The first step that is not done, or null. The owner set Terry up and has none. */
export async function stepOf(user) {
  if (user.owner) return null
  const [access, settings] = await Promise.all([ai.access(user._id), Settings.findOne({ userId: user._id }).lean()])
  return STEPS.find((step) => !step.done(user, access, settings ?? {}))?.id ?? null
}

export async function requireReady(req, _res, next) {
  if (await stepOf(req.user)) throw new HttpError(403, 'Finish setting up your account first.')
  next()
}
