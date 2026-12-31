/**
 * The weekly run. This file decides the next step and stores every result, and Python does the work.
 * Steps: fetch each source, merge, rate, read signals, pick the top papers, write briefs.
 * Everything needed to continue is in the Run document, so a restart in the middle loses nothing.
 */
import * as ai from './ai.js'
import { config } from './config.js'
import { Chat, Found, Paper, Run, Score, Script, Settings, User } from './db.js'
import { HttpError } from './errors.js'
import { FIRST_FIELD, fieldKey, fieldOf, partOf, ratedIn, searchIn, sourcesOf } from './fields.js'
import { stepOf } from './onboarding.js'
import { lastDue } from './schedule.js'
import { buzzScores, citationScores, defaultWeights, isRising, MIN_RELEVANCE, rawBuzz, total } from './scoring.js'

export const SOURCE_NAMES = { arxiv: 'arXiv', huggingface: 'Hugging Face', biorxiv: 'bioRxiv', medrxiv: 'medRxiv' }
const RATE_BATCH = 10
const SIGNAL_BATCH = 20
const BRIEF_BATCH = 5
const TRIES = 2
const TOP = 10
const MAX_CANDIDATES = 300
const RECHECK_WEEKS = 12
const SILENT_AFTER = 3 * 60_000
const MAX_KICKS = 5
const MAX_AT_ONCE = 2 // many people keep the standard time, and the free server is small

export const titleKey = (title) => title.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
const without = (ids, done) => {
  const seen = new Set(done.map(String))
  return ids.filter((id) => !seen.has(String(id)))
}

export const finishedRuns = (userId) => Run.countDocuments({ userId, status: 'done', sample: { $ne: true } })
export const currentWeights = async (settings) => settings.weights ?? defaultWeights(await finishedRuns(settings.userId))

// ---------- start and keep going ----------

export async function startRun(userId, trigger) {
  let run
  try {
    run = await Run.create({ userId, trigger })
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, 'A run is already going.')
    throw error
  }
  kick(run._id) // in the background: waking the AI service can take a minute
  return run
}

/** For a new account, once everything the search needs is known. */
export async function startFirstRun(userId) {
  if (await Run.exists({ userId })) return
  await startRun(userId, 'first').catch((error) => console.warn(error.message))
}

export async function kick(runId) {
  // Two pings at once must not both send a kick.
  const run = await Run.findOneAndUpdate(
    { _id: runId, status: 'running' },
    { $inc: { kicks: 1 }, lastSeenAt: new Date() },
    { returnDocument: 'after' },
  )
  if (!run) return
  if (run.kicks > MAX_KICKS) return fail(run, run.error || 'The AI service did not answer after several tries.')
  try {
    if (run.sample === undefined) {
      const status = await ai.readStatus()
      if (!status.reachable) throw new HttpError(503, 'The AI service is not answering.')
      const { sample } = await ai.access(run.userId)
      // Examples are for new accounts. They must not mix with real papers after a key was removed.
      if (sample && run.trigger !== 'first') return await fail(run, ai.NO_KEY)
      await Run.updateOne({ _id: runId }, { sample })
    }
    await ai.send('/run', { run_id: String(runId), web_url: config.webUrl }, 30_000)
  } catch (error) {
    console.warn('Could not start the run:', error.message)
    await Run.updateOne({ _id: runId, status: 'running' }, { error: error.message })
  }
}

/** Called by every /health ping and once a minute: start runs that are due and wake up silent ones. */
let ticking = false
export async function tick(now = new Date()) {
  if (ticking) return
  ticking = true
  try {
    for (const run of await Run.find({ status: 'running', lastSeenAt: { $lt: new Date(now - SILENT_AFTER) } }).lean()) {
      await kick(run._id)
    }
    let running = await Run.countDocuments({ status: 'running' })
    for (const user of await User.find({ suspendedAt: null }).sort({ _id: 1 }).lean()) {
      if (running >= MAX_AT_ONCE) break // the next tick starts the others
      const settings = await Settings.findOne({ userId: user._id }).lean()
      if (!settings) continue
      const due = lastDue(settings, now)
      if (due < user.createdAt) continue
      if (await Run.exists({ userId: user._id, createdAt: { $gte: due } })) continue
      if ((await stepOf(user)) || (await ai.access(user._id)).sample) continue
      await startRun(user._id, 'schedule').then(() => (running += 1), (error) => console.warn(error.message))
    }
  } finally {
    ticking = false
  }
}

/** Once a real key is there, the examples go away. Real papers and scripts are never touched. */
export async function removeSamples(userId) {
  const { known, sample } = await ai.access(userId)
  if (!known || sample) return false
  const mine = { userId, sample: true }
  if (!(await Run.exists(mine)) && !(await Score.exists(mine))) return false
  await Run.deleteMany(mine)
  await Promise.all([Score, Script, Chat].map((m) => m.deleteMany(mine)))
  await startRun(userId, 'first').catch((error) => console.warn(error.message))
  return true
}

async function checkOwner() {
  const { reachable } = await ai.readStatus()
  const owner = reachable && (await User.findOne({ owner: true }).lean())
  return owner ? removeSamples(owner._id) : false
}

/**
 * Ask terry-ai which of the owner's keys it has. This also wakes it up, so it happens only when the owner opens Terry:
 * on Render, both free services share one monthly budget of hours.
 */
let checking = null
export function checkAi() {
  checking ??= checkOwner().finally(() => (checking = null))
  return checking
}
export const isChecking = () => Boolean(checking)

/** A run looks for one field. When the field changes, the run that is going would find the wrong papers. */
export async function restartRun(userId) {
  const run = await Run.findOne({ userId, status: 'running' }).lean()
  if (!run) return
  await fail(run, 'You changed your field.')
  await startRun(userId, run.trigger === 'first' ? 'first' : 'manual').catch((error) => console.warn(error.message))
}

const finish = (run, notes = []) =>
  Run.updateOne(
    { _id: run._id },
    { status: 'done', finishedAt: new Date(), waiting: null, $unset: { error: 1 }, $push: { notes: { $each: notes } } },
  ).then(() => Found.deleteMany({ run: run._id }))

const fail = (run, error) =>
  Run.updateOne({ _id: run._id }, { status: 'failed', error, finishedAt: new Date(), waiting: null }).then(() =>
    Found.deleteMany({ run: run._id }),
  )

/** For an account that was suspended. */
export async function stopRuns(userId) {
  for (const run of await Run.find({ userId, status: 'running' }).lean()) await fail(run, ai.SUSPENDED)
}

// ---------- the next step ----------

const forAi = (p) => ({ key: String(p._id), arxivId: p.arxivId, doi: p.doi, title: p.title, abstract: p.abstract })
const papersByIds = async (ids) => {
  const found = new Map((await Paper.find({ _id: { $in: ids } }).lean()).map((p) => [String(p._id), p]))
  return ids.map((id) => found.get(String(id))).filter(Boolean)
}

/** What Python should do now, or null when there is nothing left. */
export async function nextStep(runId) {
  for (;;) {
    const run = await Run.findOneAndUpdate({ _id: runId, status: 'running' }, { lastSeenAt: new Date() }, { returnDocument: 'after' })
    if (!run) return null
    const settings = await Settings.findOne({ userId: run.userId }).lean()
    const { keys, sample, suspended } = await ai.access(run.userId)
    if (suspended) {
      await fail(run, ai.SUSPENDED)
      return null
    }
    if (run.sample === false && sample) {
      await fail(run, ai.NO_KEY)
      return null
    }
    const wait = async (step, waiting, payload) => {
      await Run.updateOne({ _id: run._id }, { waiting: { step, ...waiting } })
      return { step, keys, ...payload }
    }

    const field = fieldOf(settings)
    const source = sourcesOf(field).find((s) => !(s in run.fetched))
    if (source) {
      return wait('fetch', { source }, { source, days: run.days, search: searchIn(field, source, settings.keywords) })
    }
    if (!run.merged) {
      if (!Object.values(run.fetched).some(Number.isFinite)) {
        await fail(run, 'None of the paper sources answered. Terry tries again at the next run, or you can run it now.')
        return null
      }
      await merge(run)
      continue
    }

    const toRate = without(run.candidates, run.rated).slice(0, RATE_BATCH)
    if (toRate.length) {
      try {
        await ai.checkLimit(run.userId)
      } catch (error) {
        await fail(run, error.message)
        return null
      }
      const papers = (await papersByIds(toRate)).map(forAi)
      return wait('rate', { ids: toRate }, {
        papers,
        settings: { model: settings.briefModel, rubric: settings.rubric, scope: field.scope, areas: field.areas.map((a) => a.id), topics: field.topics },
      })
    }

    const relevant = await Score.find({ userId: run.userId, paper: { $in: run.candidates }, relevance: { $gte: MIN_RELEVANCE } }).distinct('paper')
    const pool = [...relevant, ...run.rechecks]
    const toCheck = without(pool, run.signalled).slice(0, SIGNAL_BATCH)
    if (toCheck.length) return wait('signals', { ids: toCheck }, { papers: (await papersByIds(toCheck)).map(forAi) })

    if (!run.picked) {
      await pick(run, settings, relevant, pool)
      continue
    }

    const toBrief = without(run.picked, run.briefed).slice(0, BRIEF_BATCH)
    if (toBrief.length) {
      const limited = await ai.checkLimit(run.userId).then(() => false, () => true)
      if (limited) {
        await fallbackBriefs(run, toBrief)
        continue
      }
      return wait('brief', { ids: toBrief }, { papers: (await papersByIds(toBrief)).map(forAi), settings: { model: settings.briefModel, scope: field.scope } })
    }
    await finish(run)
    return null
  }
}

// ---------- results ----------

export async function saveStep(runId, step, { result, error }) {
  const run = await Run.findOne({ _id: runId, status: 'running' }).lean()
  // A late answer from an earlier worker must not be stored twice.
  if (!run || run.waiting?.step !== step) return
  const key = `${step}:${run.waiting.source ?? run.waiting.ids[0]}`
  const seen = { lastSeenAt: new Date(), kicks: 0, waiting: null }
  if (error) {
    const count = (run.failures[key] ?? 0) + 1
    await Run.updateOne({ _id: runId }, { ...seen, error, failures: { ...run.failures, [key]: count } })
    if (count >= TRIES) await GIVE_UP[step](run, error)
    return
  }
  await SAVE[step](run, result)
  await Run.updateOne({ _id: runId }, seen)
}

const SAVE = {
  async fetch(run, { papers }) {
    await Found.create({ run: run._id, papers })
    await Run.updateOne({ _id: run._id }, { $set: { [`fetched.${run.waiting.source}`]: papers.length } })
  },

  async rate(run, { ratings, usage }) {
    await ai.saveUsage(run.userId, usage)
    const allowed = new Set(run.waiting.ids.map(String))
    const field = fieldOf(await Settings.findOne({ userId: run.userId }).lean())
    // Without a key, the examples are always about the first field.
    const rated = run.sample ? FIRST_FIELD : field
    await Score.bulkWrite(
      ratings
        .filter((r) => allowed.has(r.key))
        .map(({ key, ...r }) => ({
          updateOne: {
            filter: { userId: run.userId, paper: key },
            update: { $set: { ...r, field: fieldKey(field), part: partOf(rated, r.area), sample: Boolean(run.sample) }, $setOnInsert: { firstRun: run._id } },
            upsert: true,
          },
        })),
    )
    await Run.updateOne({ _id: run._id }, { $addToSet: { rated: { $each: run.waiting.ids } } })
  },

  async signals(run, { signals, errors }) {
    // Papers are shared, so example numbers must not replace real ones.
    if (!run.sample) await Paper.bulkWrite(
      signals
        .map(({ key, hackerNews, citations }) => {
          const known = Object.entries({ hackerNews, citations }).filter(([, v]) => Number.isFinite(v))
          return { updateOne: { filter: { _id: key }, update: { $set: Object.fromEntries(known) } } }
        })
        .filter((op) => Object.keys(op.updateOne.update.$set).length),
    )
    await Run.updateOne({ _id: run._id }, { $addToSet: { signalled: { $each: run.waiting.ids }, notes: { $each: errors ?? [] } } })
  },

  async brief(run, { briefs, usage }) {
    await ai.saveUsage(run.userId, usage)
    const allowed = new Set(run.waiting.ids.map(String))
    const ready = briefs.filter((b) => allowed.has(b.key) && b.brief)
    await Score.bulkWrite(
      ready.map((b) => ({ updateOne: { filter: { userId: run.userId, paper: b.key }, update: { $set: { brief: b.brief } } } })),
    )
    await fallbackBriefs(run, without(run.waiting.ids, ready.map((b) => b.key)))
    await Run.updateOne({ _id: run._id }, { $addToSet: { briefed: { $each: run.waiting.ids } } })
  },
}

const GIVE_UP = {
  fetch: (run, error) =>
    Run.updateOne(
      { _id: run._id },
      { $set: { [`fetched.${run.waiting.source}`]: error }, $push: { notes: `${SOURCE_NAMES[run.waiting.source]}: ${error}` } },
    ),
  async rate(run, error) {
    // If nothing worked so far, the cause is probably the key or the model, not these papers.
    if (!run.rated.length) return fail(run, error)
    await Run.updateOne(
      { _id: run._id },
      { $addToSet: { rated: { $each: run.waiting.ids } }, $push: { notes: `${run.waiting.ids.length} papers could not be rated: ${error}` } },
    )
  },
  signals: (run, error) =>
    Run.updateOne({ _id: run._id }, { $addToSet: { signalled: { $each: run.waiting.ids } }, $push: { notes: `Buzz: ${error}` } }),
  brief: (run) => fallbackBriefs(run, run.waiting.ids),
}

/** Without a written brief, show how the abstract begins. */
async function fallbackBriefs(run, ids) {
  for (const paper of await papersByIds(ids)) {
    const brief = (paper.abstract.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [paper.abstract]).slice(0, 2).join('').trim()
    await Score.updateOne({ userId: run.userId, paper: paper._id, brief: { $in: [null, ''] } }, { brief })
  }
  await Run.updateOne({ _id: run._id }, { $addToSet: { briefed: { $each: ids } } })
}

// ---------- merge and pick ----------

const FACTS = ['source', 'arxivId', 'doi', 'title', 'authors', 'abstract', 'url', 'license', 'publishedAt']

async function merge(run) {
  const raw = (await Found.find({ run: run._id }).lean()).flatMap((f) => f.papers)
  const byKey = new Map()
  const unique = []
  for (const paper of raw) {
    const keys = [paper.doi && `doi:${paper.doi}`, paper.arxivId && `arxiv:${paper.arxivId}`, `title:${titleKey(paper.title)}`].filter(Boolean)
    let known = keys.map((k) => byKey.get(k)).find(Boolean)
    if (known) {
      for (const [field, value] of Object.entries(paper)) known[field] ??= value
      known.upvotes = Math.max(known.upvotes ?? 0, paper.upvotes ?? 0)
      known.stars = Math.max(known.stars ?? 0, paper.stars ?? 0)
      known.nicheMatch ||= paper.nicheMatch
    } else {
      known = { ...paper }
      unique.push(known)
    }
    for (const k of keys) byKey.set(k, known)
  }

  // In a large field only the first papers are rated, so those that people already talk about come first.
  unique.sort((a, b) => (b.upvotes ?? 0) - (a.upvotes ?? 0))
  const ids = []
  for (const paper of unique) {
    const same = [{ titleKey: titleKey(paper.title) }]
    if (paper.doi) same.push({ doi: paper.doi })
    if (paper.arxivId) same.push({ arxivId: paper.arxivId })
    const facts = Object.fromEntries(FACTS.filter((f) => paper[f]).map((f) => [f, paper[f]]))
    const saved = await Paper.findOne({ $or: same })
    if (saved) {
      if (!run.sample) {
        if (saved.sample) saved.set({ ...facts, sample: false, upvotes: 0, stars: 0, hackerNews: undefined, citations: undefined })
        saved.upvotes = Math.max(saved.upvotes, paper.upvotes ?? 0)
        saved.stars = Math.max(saved.stars, paper.stars ?? 0)
        await saved.save()
      }
      if (paper.nicheMatch) ids.push(saved._id)
    } else if (paper.nicheMatch) {
      const created = await Paper.create({
        ...facts, titleKey: titleKey(paper.title), upvotes: paper.upvotes, stars: paper.stars, sample: Boolean(run.sample),
      }).catch((error) => {
        if (error.code !== 11000) throw error
        return Paper.findOne({ $or: same }) // someone else's run saved it a moment ago
      })
      ids.push(created._id)
    }
  }

  // Sample runs always list the same papers, so there they count as new every time.
  // A paper that was rated for an earlier field is rated again for the new one, unless the person removed it.
  const field = ratedIn(fieldOf(await Settings.findOne({ userId: run.userId }).lean()))
  const known = await Score.find({ userId: run.userId, $or: [{ field }, { dismissed: true }], ...(run.sample ? { sample: { $ne: true } } : {}) }).distinct('paper')
  const candidates = without(ids, known)
  const rechecks = run.sample
    ? []
    : await Score.find({
        userId: run.userId,
        field,
        paper: { $nin: candidates },
        relevance: { $gte: MIN_RELEVANCE },
        dismissed: false,
        sample: { $ne: true },
        createdAt: { $gte: new Date(Date.now() - RECHECK_WEEKS * 7 * 86_400_000) },
      }).distinct('paper')
  const notes = candidates.length > MAX_CANDIDATES ? [`Only ${MAX_CANDIDATES} of ${candidates.length} new papers were rated.`] : []
  await Run.updateOne(
    { _id: run._id },
    { merged: true, candidates: candidates.slice(0, MAX_CANDIDATES), rechecks, $push: { notes: { $each: notes } } },
  )
}

async function pick(run, settings, fresh, pool) {
  const papers = await papersByIds(pool)
  const scores = new Map((await Score.find({ userId: run.userId, paper: { $in: pool } }).lean()).map((s) => [String(s.paper), s]))
  const buzz = buzzScores(papers)
  const citations = citationScores(papers)
  const weights = await currentWeights(settings)
  const isNew = new Set(fresh.map(String))
  const rows = papers.map((paper, i) => {
    const score = scores.get(String(paper._id))
    const raw = rawBuzz(paper)
    return {
      id: paper._id,
      raw,
      buzz: buzz[i],
      citations: citations[i],
      rising: !isNew.has(String(paper._id)) && isRising(score.lastBuzz, raw),
      total: total({ appeal: score.appeal, relevance: score.relevance, buzz: buzz[i], citations: citations[i] }, weights),
    }
  })
  const top = rows
    .filter((r) => isNew.has(String(r.id)) || r.rising)
    .sort((a, b) => b.total - a.total)
    .slice(0, TOP)
  const chosen = new Set(top.map((r) => r.id))
  await Score.bulkWrite(
    rows.map((r) => ({
      updateOne: {
        filter: { userId: run.userId, paper: r.id, 'lists.run': { $ne: run._id } },
        update: {
          $set: { lastBuzz: r.raw },
          ...(chosen.has(r.id) && { $push: { lists: { run: run._id, buzz: r.buzz, citations: r.citations, rising: r.rising } } }),
        },
      },
    })),
  )
  await Run.updateOne({ _id: run._id }, { picked: top.map((r) => r.id) })
}
