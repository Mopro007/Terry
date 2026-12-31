/** Plan the animations of a video. The video stays on the person's device: only its words come here. */
import { randomUUID } from 'node:crypto'
import * as ai from './ai.js'
import { Paper, Script, Settings } from './db.js'
import { HttpError } from './errors.js'
import { forPython } from './scripts.js'

const MOST_WORDS = 1200 // more than five minutes of speech
const KEEP = 15 * 60_000
// A plan is only needed until the app has fetched it, so it stays in memory. After a restart the app asks again.
const jobs = new Map()

/** For accounts that never chose one. Drawing a clear scene needs a strong model, but not the most expensive one. */
const pickModel = ({ sample, claude, gemini }) => (sample || claude ? 'claude-sonnet-5-6' : gemini ? 'gemini-4-hydrogen' : 'gpt-6.2-sol')

function checkWords(list) {
  const fine = Array.isArray(list) && list.length >= 5 && list.length <= MOST_WORDS && list.every(
    (w) => typeof w?.text === 'string' && w.text.length <= 60 && Number.isFinite(w.start) && Number.isFinite(w.end) && w.start >= 0 && w.end >= w.start,
  )
  if (!fine) throw new HttpError(400, 'Terry needs a video with at least a few spoken words, and at most five minutes long.')
  return list.map(({ text, start, end }) => ({ text, start, end }))
}

/** Only a sample script gets sample scenes. In a real video they would show something nobody said. */
async function whoPays(userId, isSample) {
  let has = await ai.access(userId)
  if (!has.known) {
    await ai.readStatus()
    has = await ai.access(userId)
  }
  if (has.sample && !isSample) throw new HttpError(400, ai.NO_KEY)
  return has
}

async function plan(userId, words, script) {
  const has = await whoPays(userId, script?.sample)
  const settings = await Settings.findOne({ userId }).lean()
  const model = settings.animationModel ?? pickModel(has)
  await ai.needKey(userId, model, script?.sample)
  const paper = script && (await Paper.findById(script.paper).lean())
  const { scenes } = await ai.ask(userId, '/animations', { paper: paper ? forPython(paper) : null, model, words })
  return { scenes, sample: has.sample, paper: paper?.title ?? null }
}

export async function start(userId, { words, script: scriptId }) {
  const spoken = checkWords(words)
  for (const [id, job] of jobs) if (Date.now() - job.at > KEEP) jobs.delete(id)
  if ([...jobs.values()].some((j) => j.userId === String(userId) && j.state === 'working')) throw new HttpError(409, 'Terry is already planning animations.')
  await ai.checkLimit(userId)
  const script = scriptId && (await Script.findOne({ _id: scriptId, userId }, 'paper sample').lean())
  const job = { userId: String(userId), state: 'working', at: Date.now() }
  const id = randomUUID()
  jobs.set(id, job)
  plan(userId, spoken, script).then(
    (result) => Object.assign(job, { state: 'done', ...result }),
    (error) => {
      if (!(error instanceof HttpError)) console.error(error)
      Object.assign(job, { state: 'failed', error: error instanceof HttpError ? error.message : 'Something went wrong. Please try again.' })
    },
  )
  return { id }
}

export function read(userId, id) {
  const job = jobs.get(id)
  if (job?.userId !== String(userId)) throw new HttpError(404, 'This plan is gone. Please generate the animations again.')
  const { state, scenes, sample, paper, error } = job
  return { state, scenes, sample, paper, error }
}
