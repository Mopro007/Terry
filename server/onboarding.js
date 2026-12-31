/**
 * What a new person has to finish before Terry opens, in order. Their email is checked before the account exists.
 * To add a step: one entry here, one screen in web/src/Welcome.jsx, and its route above the gate in routes.js.
 */
import { VERSION } from '../web/src/terms.js'
import * as ai from './ai.js'
import { HttpError } from './errors.js'

export const STEPS = [
  { id: 'key', done: (_user, access) => !access.sample },
  { id: 'terms', done: (user) => user.terms?.version === VERSION },
]

/** The first step that is not done, or null. The owner set Terry up and has none. */
export async function stepOf(user) {
  if (user.owner) return null
  const access = await ai.access(user._id)
  return STEPS.find((step) => !step.done(user, access))?.id ?? null
}

export async function requireReady(req, _res, next) {
  if (await stepOf(req.user)) throw new HttpError(403, 'Finish setting up your account first.')
  next()
}
