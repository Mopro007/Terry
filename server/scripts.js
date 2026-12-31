/** Writing, comparing, reviewing and editing scripts. The slow parts run in the background and the app polls. */
import * as ai from './ai.js'
import { MODELS } from './config.js'
import { Event, Paper, Score, Script, Settings, User } from './db.js'
import { HttpError } from './errors.js'
import { fieldOf } from './fields.js'
import { OWN } from './styles.js'

const JOB_LIMIT = 10 * 60_000
const MAX_VERSIONS = 30
const MAX_EXAMPLES = 3
const EDIT_GAP = 10 * 60_000

export const spoken = (s) => `${s.hook ?? ''}\n\n${s.body ?? ''}`.trim()
const plain = (text) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
export const forPython = (p) => ({
  arxivId: p.arxivId ?? '', doi: p.doi, source: p.source, license: p.license, title: p.title, authors: p.authors, abstract: p.abstract, url: p.url,
})

async function checkModel(userId, id, isSample) {
  if (!MODELS.some((m) => m.id === id)) throw new HttpError(400, 'Choose a model from the list.')
  await ai.needKey(userId, id, isSample)
  return id
}

async function examples(userId, paper) {
  const settings = await Settings.findOne({ userId }).lean()
  if (!settings.learnFromScripts) return []
  const approved = await Script.find({
    userId, paper: { $ne: paper }, sample: { $ne: true }, status: { $in: ['approved', 'filmed', 'posted'] },
  }).sort({ updatedAt: -1 }).limit(MAX_EXAMPLES).lean()
  return approved.map(spoken)
}

/** Whose voice the script has. The owner's is built in, until they describe another one. */
export async function speakerOf(userId) {
  const [user, settings] = await Promise.all([User.findById(userId, 'owner').lean(), Settings.findOne({ userId }).lean()])
  const { about = '', sample = '' } = settings.voice ?? {}
  return { home: Boolean(user?.owner) && !about && !sample, about, sample, field: fieldOf(settings).scope }
}

/** Take the job, unless another one is still going. */
async function claim(userId, paperId, kind, filter = {}) {
  await ai.checkLimit(userId)
  await Script.updateOne({ userId, paper: paperId }, { $setOnInsert: { userId, paper: paperId } }, { upsert: true })
  const job = { kind, stage: 'writing', startedAt: new Date() }
  const script = await Script.findOneAndUpdate(
    {
      userId, paper: paperId, ...filter,
      $or: [{ job: null }, { 'job.error': { $exists: true } }, { 'job.startedAt': { $lt: new Date(Date.now() - JOB_LIMIT) } }],
    },
    { job },
    { returnDocument: 'after' },
  )
  if (!script) throw new HttpError(409, 'Terry is already working on this script.')
  return script
}

function background(script, work) {
  // Only touch the script while this job still owns it.
  const mine = { _id: script._id, 'job.startedAt': script.job.startedAt }
  const save = (update) => Script.updateOne(mine, update)
  work(save).catch(async (error) => {
    if (!(error instanceof HttpError)) console.error(error)
    await save({ job: { ...script.job, error: error instanceof HttpError ? error.message : 'Something went wrong. Please try again.' } })
  })
  return script
}

const fresh = (draft, model, sample, style) => ({
  hook: draft.hook, body: draft.body, claims: draft.claims, unsourcedNumbers: draft.unsourcedNumbers,
  pronunciations: draft.pronunciations, captions: draft.captions, fullText: draft.fullText, model, style, sample: Boolean(sample),
})
const keepOld = (script) =>
  script.hook ? { $push: { versions: { $each: [{ hook: script.hook, body: script.body, model: script.model, at: new Date() }], $slice: -MAX_VERSIONS } } } : {}

async function review(userId, paper, draft, save) {
  await save({ 'job.stage': 'reviewing' })
  const { reviewModel } = await Settings.findOne({ userId }).lean()
  // A script without a review is still useful, so a failed review is only noted.
  const result = await ai
    .needKey(userId, reviewModel, draft.sample)
    .then(() => ai.ask(userId, '/review', { paper: forPython(paper), model: reviewModel, script: { hook: draft.hook, body: draft.body, claims: draft.claims } }))
    .catch((error) => ({ verdict: '', issues: [], error: error.message }))
  await save({ review: { ...result, model: reviewModel, at: new Date() }, job: null })
}

export async function write(userId, paperId, models, style) {
  const isSample = Boolean(await Score.exists({ userId, paper: paperId, sample: true }))
  for (const model of models) await checkModel(userId, model, isSample)
  const paper = await Paper.findById(paperId).lean()
  await Settings.updateOne({ userId }, { scriptStyle: style.id, ...(style.id === OWN && { ownStructure: style.structure }) })
  const script = await claim(userId, paperId, models.length > 1 ? 'compare' : 'write')
  return background(script, async (save) => {
    const body = { paper: forPython(paper), examples: await examples(userId, paperId), structure: style.structure, speaker: await speakerOf(userId) }
    const settled = await Promise.allSettled(models.map((model) => ai.ask(userId, '/script', { ...body, model })))
    const { sample } = await ai.access(userId)
    const drafts = settled.flatMap((s, i) => (s.status === 'fulfilled' ? [{ ...fresh(s.value, models[i], sample, style) }] : []))
    if (!drafts.length) throw settled[0].reason
    if (drafts.length > 1) {
      if (Math.random() < 0.5) drafts.reverse()
      await save({ drafts, status: 'pick', job: null, note: '', sample: Boolean(sample) })
      return
    }
    const failed = settled.find((s) => s.status === 'rejected')
    const note = failed ? `Only one model answered. The other said: ${failed.reason.message}` : ''
    await save({ ...drafts[0], status: 'draft', drafts: [], review: null, note, ...keepOld(script) })
    await review(userId, paper, drafts[0], save)
  })
}

export async function rewrite(userId, script, instruction) {
  const paper = await Paper.findById(script.paper).lean()
  const model = await checkModel(userId, script.model, script.sample)
  const claimed = await claim(userId, script.paper, 'rewrite', { hook: { $exists: true } })
  return background(claimed, async (save) => {
    const draft = await ai.ask(userId, '/rewrite', {
      paper: forPython(paper), model, examples: await examples(userId, script.paper), spoken: spoken(claimed), instruction,
      structure: claimed.style?.structure ?? '', speaker: await speakerOf(userId),
    })
    const { sample } = await ai.access(userId)
    await save({ ...fresh(draft, model, sample, claimed.style), status: 'draft', review: null, note: '', ...keepOld(claimed) })
    await review(userId, paper, { ...draft, sample }, save)
  })
}

/** The person picks a draft without knowing who wrote it. */
export async function pickDraft(userId, script, index) {
  const draft = script.drafts[index]
  if (!draft) throw new HttpError(400, 'Choose one of the two drafts.')
  const loser = script.drafts[1 - index]
  const job = { kind: 'review', stage: 'reviewing', startedAt: new Date() }
  const updated = await Script.findOneAndUpdate(
    { _id: script._id, status: 'pick' },
    { ...draft, status: 'draft', drafts: [], review: null, job, ...keepOld(script) },
    { returnDocument: 'after' },
  )
  if (!updated) throw new HttpError(409, 'You already picked a draft.')
  await Event.create({ userId, type: 'compare', paper: script.paper, data: { winner: draft.model, loser: loser.model, sample: draft.sample } })
  const paper = await Paper.findById(script.paper).lean()
  return background(updated, (save) => review(userId, paper, draft, save))
}

export async function edit(userId, script, { hook, body, source = 'me' }) {
  if (typeof hook !== 'string' || typeof body !== 'string' || !spoken({ hook, body }) || hook.length + body.length > 20_000) {
    throw new HttpError(400, 'The script can’t be empty or longer than 20,000 characters.')
  }
  if (script.job && !script.job.error && script.job.stage === 'writing') throw new HttpError(409, 'Wait until the new version is ready.')
  const text = plain(spoken({ hook, body }))
  // A claim whose sentence is gone was checked against text that no longer exists.
  const claims = script.claims.map((c) => ({ ...c, edited: !text.includes(plain(c.sentence)) }))
  const last = script.versions.at(-1)
  // Autosave sends many small edits, so keep one old version for each editing session.
  const keep = source !== 'me' || !last || last.model || Date.now() - new Date(last.at) > EDIT_GAP
  const version = { hook: script.hook, body: script.body, at: new Date() }
  return Script.findByIdAndUpdate(
    script._id,
    {
      hook, body, claims, ...(source === 'chat' && { status: 'draft' }),
      ...(keep && { $push: { versions: { $each: [version], $slice: -MAX_VERSIONS } } }),
    },
    { returnDocument: 'after' },
  )
}
