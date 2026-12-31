import express from 'express'
import mongoose from 'mongoose'
import { admin } from './admin.js'
import * as ai from './ai.js'
import * as animations from './animations.js'
import { accountView, deleteAccount } from './account.js'
import * as auth from './auth.js'
import { sendCode, useCode, validEmail } from './codes.js'
import { BRIEF_MODELS, config, modelName, MODELS, providerOf } from './config.js'
import { Chat, Event, Paper, PERSONAL, Run, Score, Script, Session, Settings, User } from './db.js'
import { HttpError } from './errors.js'
import { fieldKey, FIELDS, fieldOf, FIRST_FIELD, MAX_FIELD, OWN_FIELD, ownField, partOf, ratedIn } from './fields.js'
import { checkFormat, keyEndings, PROVIDERS, removeKey, saveKey } from './keys.js'
import { hashed, mailReady } from './mail.js'
import { requireReady, stepOf } from './onboarding.js'
import { pagePicture } from './pictures.js'
import { reports } from './reports.js'
import { checkAi, currentWeights, finishedRuns, isChecking, removeSamples, restartRun, SOURCE_NAMES, startFirstRun, startRun } from './runs.js'
import { validRunTime } from './schedule.js'
import { defaultWeights, MIN_RELEVANCE, total } from './scoring.js'
import * as scripts from './scripts.js'
import { HOME, readStyle, STYLES } from './styles.js'
import { VERSION } from '../web/src/terms.js'

export const api = express.Router()
api.use(auth.sameOrigin)

const oneOf = (value, allowed, message) => {
  if (!allowed.includes(value)) throw new HttpError(400, message)
  return value
}
const text = (value, max, message) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new HttpError(400, message)
  return value.trim()
}
api.param('id', (_req, _res, next, id) => next(mongoose.isObjectIdOrHexString(id) ? undefined : new HttpError(404, 'Not found.')))

// ---------- sign in ----------

const STATUS_LIFE = 60_000
async function session(user) {
  const { sample } = await ai.access(user._id)
  return { user: { email: user.email, owner: user.owner }, step: await stepOf(user), ai: { sample, checking: user.owner && isChecking() } }
}

api.get('/session', async (req, res) => {
  const user = await auth.currentUser(req)
  if (user) {
    // Only the owner's keys can be in terry-ai, so nobody else has to wake it up.
    if (user.owner && ai.statusAge() > STATUS_LIFE) checkAi().catch((error) => console.error(error))
    return res.json(await session(user))
  }
  const needsSetup = !(await User.exists({}))
  res.json({ user: null, needsSetup, needsCode: needsSetup && Boolean(config.setupCode), signup: mailReady() })
})

api.post('/setup', async (req, res) => {
  const { email, password, code } = req.body
  if (await User.exists({})) throw new HttpError(409, 'Terry already has an account. Please sign in.')
  if (config.setupCode) {
    auth.checkAttempts(req.ip)
    if (!auth.same(code || '', config.setupCode)) {
      auth.countFailure(req.ip)
      throw new HttpError(403, 'That setup code is not right. It is SETUP_CODE in your Render settings.')
    }
  }
  const user = await createUser(req, { email, password, owner: true }, 'Terry already has an account. Please sign in.')
  await auth.signIn(res, user)
  res.status(201).json(await session(user))
})

/** Everybody after the owner: a code by email, then the account. The answer never says who has an account already. */
api.post('/signup/code', async (req, res) => {
  const email = validEmail(req.body.email)
  if (!(await User.exists({ owner: true }))) throw new HttpError(403, 'Terry is not set up yet.')
  await sendCode('signup', email, req.ip, Boolean(await User.exists({ email })))
  res.status(204).end()
})

const PEOPLE_PER_IP = 3 // new accounts a day
api.post('/signup', async (req, res) => {
  const email = validEmail(req.body.email)
  auth.validPassword(req.body.password) // before the code, because a code works once
  const ip = hashed(req.ip)
  if ((await User.countDocuments({ signupIp: ip, createdAt: { $gt: new Date(Date.now() - 86_400_000) } })) >= PEOPLE_PER_IP) {
    throw new HttpError(429, 'Too many new accounts came from your network today. Please try again tomorrow.')
  }
  await useCode('signup', email, req.body.code)
  const user = await createUser(req, { email, password: req.body.password, owner: false, signupIp: ip }, 'This email already has an account. Please sign in.')
  await auth.signIn(res, user)
  res.status(201).json(await session(user))
})

/** The same answer for every address. The email goes out in the background, so its time gives nothing away either. */
api.post('/password/code', async (req, res) => {
  const email = validEmail(req.body.email)
  if (!mailReady()) throw new HttpError(503, 'Terry can’t send emails yet. Please try again another day.')
  if ((await auth.currentUser(req))?.email === email) await sendCode('password', email, null)
  else if (await User.exists({ email })) sendCode('password', email, req.ip).catch((error) => console.warn('Password code:', error.message))
  res.status(204).end()
})

/** Signs out every device, then signs in this one. */
api.post('/password', async (req, res) => {
  const email = validEmail(req.body.email)
  auth.validPassword(req.body.password)
  await useCode('password', email, req.body.code)
  if (await User.exists({ email, suspendedAt: { $ne: null } })) throw new HttpError(403, auth.SUSPENDED)
  const user = await User.findOneAndUpdate({ email }, { passwordHash: await auth.hashPassword(req.body.password) }, { returnDocument: 'after' })
  if (!user) throw new HttpError(400, 'This code is wrong or too old. Check it, or ask for a new one.')
  await Session.deleteMany({ userId: user._id })
  auth.forgetFailures(req.ip)
  await auth.signIn(res, user)
  res.json(await session(user))
})

function timezoneOf(value) {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: String(value) }).resolvedOptions().timeZone
  } catch {
    return undefined // the standard one
  }
}

/** The owner starts with a first run: examples, or real papers if there is a key. Everybody else gets it after the last step. */
async function createUser(req, { email, password, owner, signupIp }, taken) {
  auth.validPassword(password)
  const user = await User.create({ email: validEmail(email), owner, signupIp, passwordHash: await auth.hashPassword(password) }).catch((error) => {
    throw error.code === 11000 ? new HttpError(409, taken) : error
  })
  await Settings.create({ userId: user._id, timezone: req.body.timezone && timezoneOf(req.body.timezone) })
  if (owner) await startRun(user._id, 'first')
  return user
}

api.post('/login', async (req, res) => {
  auth.checkAttempts(req.ip)
  const { email, password } = req.body
  const user = typeof email === 'string' && typeof password === 'string' && (await User.findOne({ email: email.trim().toLowerCase() }))
  if (!user || !(await auth.checkPassword(password.slice(0, 200), user.passwordHash))) {
    auth.countFailure(req.ip)
    throw new HttpError(401, 'Wrong email or password.')
  }
  auth.forgetFailures(req.ip)
  if (user.suspendedAt) throw new HttpError(403, auth.SUSPENDED)
  await auth.signIn(res, user)
  res.json(await session(user))
})

api.post('/logout', async (req, res) => {
  await auth.signOut(req, res)
  res.status(204).end()
})

api.use(auth.requireUser)
api.use('/admin', auth.ownerOnly, admin)

// Everything down to the gate also works while someone is still setting up their account.

// ---------- AI keys ----------

api.get('/settings', async (req, res) => res.json(await settingsView(req.user._id)))

const providerIn = (req) => oneOf(req.params.provider, Object.keys(PROVIDERS), 'Unknown provider.')
/** The model for each kind of work when a person has only this key. */
const SONNET_FOR = { chatModel: 'claude-sonnet-5-6', animationModel: 'claude-sonnet-5-6' }
const all = (model) => ({ scriptModel: model, reviewModel: model, chatModel: model, animationModel: model })
const STANDARD = { claude: { ...all('claude-opus-5-6'), ...SONNET_FOR }, gemini: all('gemini-4-hydrogen'), openai: all('gpt-6.2-sol') }

api.put('/keys/:provider', async (req, res) => {
  const userId = req.user._id
  const provider = providerIn(req)
  const key = checkFormat(req.body.key)
  await ai.send('/check-key', { provider, key }, 60_000)
  await saveKey(userId, provider, key)
  const has = await ai.access(userId)
  if (has.known) {
    // Work whose model has no key could not be done, so this provider takes it over. Working choices stay.
    const settings = await Settings.findOne({ userId }).lean()
    const stuck = Object.entries(STANDARD[provider]).filter(([job]) => !has[providerOf(settings[job])])
    await Settings.updateOne({ userId }, { $set: Object.fromEntries(stuck) })
  }
  await removeSamples(userId)
  res.json(await settingsView(userId))
})

api.delete('/keys/:provider', async (req, res) => {
  await removeKey(req.user._id, providerIn(req))
  res.json(await settingsView(req.user._id))
})

// ---------- field and voice ----------

/** `{ id }` for a ready field, or `{ id: 'own', description }`. The person's own AI key pays for setting that up. */
api.put('/field', async (req, res) => {
  const userId = req.user._id
  const settings = await Settings.findOne({ userId }).lean()
  let field
  if (req.body.id === OWN_FIELD) {
    const description = text(req.body.description, MAX_FIELD, `Describe your field in up to ${MAX_FIELD} characters.`)
    if (settings.field?.description === description) field = settings.field
    else {
      if ((await ai.access(userId)).sample) throw new HttpError(400, ai.NO_KEY)
      await ai.checkLimit(userId)
      field = ownField(description, await ai.ask(userId, '/field', { description, model: settings.briefModel }))
    }
  } else {
    field = FIELDS.find((f) => f.id === req.body.id)
    if (!field) throw new HttpError(400, 'Choose a field from the list, or describe your own.')
  }
  const update = { field: field.id === OWN_FIELD ? field : { id: field.id } }
  if (fieldKey(field) === fieldKey(fieldOf(settings))) await Settings.updateOne({ userId }, update) // keeps their own search words
  else {
    await Settings.updateOne({ userId }, { ...update, keywords: field.keywords, rubric: field.rubric })
    await restartRun(userId)
  }
  res.json(await settingsView(userId))
})

const MAX_VOICE = 1500
const MAX_SAMPLE = 5000

/** How the person talks, for their scripts. Two empty texts mean a plain voice, or the built-in one for the owner. */
api.put('/voice', async (req, res) => {
  const read = (value, max, name) => {
    if (typeof (value ?? '') !== 'string' || (value ?? '').length > max) throw new HttpError(400, `${name} can have up to ${max.toLocaleString('en')} characters.`)
    return (value ?? '').trim()
  }
  const voice = { about: read(req.body.about, MAX_VOICE, 'The description'), sample: read(req.body.sample, MAX_SAMPLE, 'The sample') }
  await Settings.updateOne({ userId: req.user._id }, { voice })
  res.json(await settingsView(req.user._id))
})

// ---------- terms ----------

/** The last step. The first look for papers starts here, because everything it needs is known now. */
api.post('/terms', async (req, res) => {
  if (req.body.version !== VERSION) throw new HttpError(409, 'The terms have changed. Reload the page to read them.')
  const before = await stepOf(req.user)
  if (before && before !== 'terms') throw new HttpError(409, 'Finish the earlier steps first.')
  const user = await User.findByIdAndUpdate(req.user._id, { terms: { version: VERSION, at: new Date() } }, { returnDocument: 'after' }).lean()
  await startFirstRun(user._id)
  res.json(await session(user))
})

// ---------- account ----------

api.get('/account', async (req, res) => res.json(await accountView(req.user)))

api.delete('/account', async (req, res) => {
  auth.checkAttempts(req.ip)
  if (req.user.owner) throw new HttpError(403, 'The owner’s account can’t be deleted here, because Terry belongs to it.')
  if (typeof req.body.password !== 'string' || !(await auth.checkPassword(req.body.password.slice(0, 200), req.user.passwordHash))) {
    auth.countFailure(req.ip)
    throw new HttpError(403, 'That password is not right.')
  }
  await deleteAccount(req.user._id)
  await auth.signOut(req, res)
  res.status(204).end()
})

/** What someone says they have left with a provider today. Terry counts down from it. */
api.put('/account/credit/:provider', async (req, res) => {
  const provider = providerIn(req)
  const { amount } = req.body
  if (amount !== null && (!Number.isFinite(amount) || amount < 0 || amount > 100_000)) throw new HttpError(400, 'Enter the credit in dollars, such as 20.')
  await Settings.updateOne({ userId: req.user._id }, amount === null ? { $unset: { [`credits.${provider}`]: 1 } } : { $set: { [`credits.${provider}`]: { amount, at: new Date() } } })
  res.json(await accountView(req.user))
})

// ---------- export ----------

api.get('/export', async (req, res) => {
  const data = { exportedAt: new Date() }
  for (const [name, model] of Object.entries(PERSONAL)) data[name.toLowerCase()] = await model.find({ userId: req.user._id }, '-userId -__v').lean()
  data.papers = await Paper.find({ _id: { $in: data.score.map((s) => s.paper) } }, '-__v').lean()
  res.attachment(`terry-${new Date().toISOString().slice(0, 10)}.json`).json(data)
})

// ---------- problem reports ----------

api.use('/reports', reports)

// ---------- the gate ----------

api.use(requireReady)

// ---------- papers ----------

const PAPER_FIELDS = 'title authors abstract url source publishedAt upvotes stars hackerNews citations arxivId'

function row(score, weights, runId) {
  const { paper } = score
  const listed = (runId && score.lists.find((l) => String(l.run) === runId)) || score.lists.at(-1) || {}
  const parts = { appeal: score.appeal, relevance: score.relevance, buzz: listed.buzz ?? 50, citations: listed.citations ?? null }
  return {
    ...paper, id: paper._id, _id: undefined, authors: paper.authors.slice(0, 6), moreAuthors: Math.max(0, paper.authors.length - 6),
    part: score.part ?? partOf(FIRST_FIELD, score.area), tags: score.tags, brief: score.brief || '', relevanceReason: score.relevanceReason, appealReason: score.appealReason,
    rating: score.rating, rising: Boolean(listed.rising), sample: Boolean(score.sample), parts, total: total(parts, weights),
  }
}

const weightsOf = async (userId) => currentWeights(await Settings.findOne({ userId }).lean())

api.get('/papers', async (req, res) => {
  const userId = req.user._id
  const run = mongoose.isObjectIdOrHexString(req.query.run)
    ? await Run.findOne({ _id: req.query.run, userId }).lean()
    : await Run.findOne({ userId, status: 'done' }).sort({ createdAt: -1 }).lean()
  const weights = await weightsOf(userId)
  if (!run) return res.json({ run: null, papers: [], weights })
  const scores = await Score.find({ userId, 'lists.run': run._id, dismissed: false }).populate('paper', PAPER_FIELDS).lean()
  const states = await Script.find({ userId, paper: { $in: scores.map((s) => s.paper._id) } }, 'paper status job').lean()
  const script = new Map(states.map((s) => [String(s.paper), working(s) ? 'writing' : s.status]))
  const papers = scores
    .map((s) => ({ ...row(s, weights, String(run._id)), script: script.get(String(s.paper._id)) ?? 'none' }))
    .sort((a, b) => b.total - a.total)
  res.json({ run: runView(run), papers, weights })
})

async function findScore(req) {
  const score = await Score.findOne({ userId: req.user._id, paper: req.params.id }).populate('paper', PAPER_FIELDS).lean()
  if (!score) throw new HttpError(404, 'This paper is not in your list.')
  return score
}

api.get('/papers/:id', async (req, res) => {
  const [score, weights, script, chat] = await Promise.all([
    findScore(req),
    weightsOf(req.user._id),
    Script.findOne({ userId: req.user._id, paper: req.params.id }).lean(),
    Chat.findOne({ userId: req.user._id, paper: req.params.id }).lean(),
  ])
  res.json({ paper: row(score, weights), script: scriptView(script), chat: chat?.messages ?? [] })
})

api.patch('/papers/:id', async (req, res) => {
  const update = {}
  if ('rating' in req.body) update.rating = oneOf(req.body.rating, [0, 1, 2, 3, 4, 5], 'Rate from 1 to 5.')
  if ('dismissed' in req.body) update.dismissed = req.body.dismissed === true
  if (!Object.keys(update).length) throw new HttpError(400, 'Nothing to change.')
  const score = await Score.findOneAndUpdate({ userId: req.user._id, paper: req.params.id }, update)
  if (!score) throw new HttpError(404, 'This paper is not in your list.')
  await Event.create({ userId: req.user._id, type: 'paper', paper: req.params.id, data: update })
  res.json(update)
})

// ---------- scripts ----------

const JOB_LIMIT = 10 * 60_000
const working = (s) => Boolean(s.job && !s.job.error && Date.now() - new Date(s.job.startedAt) < JOB_LIMIT)

function scriptView(s) {
  if (!s) return null
  const stopped = s.job && !s.job.error && !working(s)
  return {
    id: s._id, paper: s.paper, status: s.status, note: s.note, model: s.model && modelName(s.model), style: s.style?.name, hook: s.hook, body: s.body,
    job: s.job && { kind: s.job.kind, stage: s.job.stage, error: stopped ? 'This took too long and was stopped. Please try again.' : s.job.error },
    claims: s.claims, unsourcedNumbers: s.unsourcedNumbers, pronunciations: s.pronunciations, captions: s.captions, fullText: s.fullText,
    review: s.review && { ...s.review, model: modelName(s.review.model) }, sample: Boolean(s.sample), views: s.views ?? null, updatedAt: s.updatedAt,
    versions: s.versions.map(({ hook, body, at, model }) => ({ hook, body, at, model: model && modelName(model) })),
    // The models stay secret until one draft is picked.
    drafts: s.drafts.map(({ hook, body, claims }) => ({ hook, body, unchecked: claims.filter((c) => c.problem).length })),
  }
}

api.get('/scripts', async (req, res) => {
  const list = await Script.find({ userId: req.user._id, $or: [{ status: { $nin: ['none', 'dismissed'] } }, { job: { $ne: null }, status: 'none' }] })
    .sort({ updatedAt: -1 }).populate('paper', 'title').lean()
  res.json(list.map((s) => ({ ...scriptView({ ...s, paper: s.paper._id }), versions: undefined, title: s.paper.title })))
})

async function findScript(req) {
  const script = await Script.findOne({ _id: req.params.id, userId: req.user._id }).lean()
  if (!script) throw new HttpError(404, 'This script does not exist.')
  return script
}

api.post('/papers/:id/scripts', async (req, res) => {
  await findScore(req)
  const models = [...new Set(Array.isArray(req.body.models) ? req.body.models : [])]
  if (models.length < 1 || models.length > 2) throw new HttpError(400, 'Choose one model, or two different ones to compare.')
  res.status(202).json(scriptView((await scripts.write(req.user._id, req.params.id, models, readStyle(req.body.style))).toObject()))
})

const NEXT_STATUS = ['draft', 'approved', 'filmed', 'posted', 'dismissed']

api.patch('/scripts/:id', async (req, res) => {
  let script = await findScript(req)
  if ('hook' in req.body || 'body' in req.body) script = (await scripts.edit(req.user._id, script, { ...req.body, source: 'me' })).toObject()
  const update = {}
  if ('status' in req.body) {
    update.status = oneOf(req.body.status, NEXT_STATUS, 'Unknown status.')
    if (!script.hook && update.status !== 'dismissed') throw new HttpError(409, 'There is no finished script yet.')
    if (update.status === 'posted') update.postedAt = new Date()
  }
  if ('views' in req.body) {
    if (!Number.isInteger(req.body.views) || req.body.views < 0) throw new HttpError(400, 'Views must be a whole number.')
    update.views = req.body.views
  }
  if (Object.keys(update).length) {
    script = await Script.findByIdAndUpdate(script._id, update, { returnDocument: 'after' }).lean()
    await Event.create({ userId: req.user._id, type: 'script', paper: script.paper, data: update })
  }
  res.json(scriptView(script))
})

api.post('/scripts/:id/pick', async (req, res) => {
  res.json(scriptView((await scripts.pickDraft(req.user._id, await findScript(req), req.body.draft)).toObject()))
})

api.post('/scripts/:id/rewrite', async (req, res) => {
  const instruction = text(req.body.instruction, 1000, 'Say what should change, in up to 1,000 characters.')
  res.status(202).json(scriptView((await scripts.rewrite(req.user._id, await findScript(req), instruction)).toObject()))
})

// ---------- video animations ----------

api.post('/animations', async (req, res) => {
  const { words, script } = req.body
  if (script != null && !mongoose.isObjectIdOrHexString(script)) throw new HttpError(400, 'Unknown script.')
  res.status(202).json(await animations.start(req.user._id, { words, script }))
})

api.get('/animations/:plan', (req, res) => {
  res.json(animations.read(req.user._id, req.params.plan))
})

/** The first page of the script's paper, for the video. No AI, so it costs nothing. */
api.get('/scripts/:id/page', async (req, res) => {
  const { paper: id } = await findScript(req)
  const paper = await Paper.findById(id).lean()
  if (!paper) throw new HttpError(404, 'This paper is gone.')
  const { title, authors, abstract, url } = paper
  res.json({ title, authors, abstract, source: url, picture: await pagePicture(paper) })
})

// ---------- chat ----------

const HISTORY = 20
const chatFilter = (req) => ({ userId: req.user._id, paper: req.params.id })
const chatting = new Set()

api.post('/papers/:id/chat', async (req, res) => {
  const question = text(req.body.question, 4000, 'Ask a question in up to 4,000 characters.')
  const score = await findScore(req)
  const key = `${req.user._id}:${req.params.id}`
  if (chatting.has(key)) throw new HttpError(409, 'Terry is still answering your last question.')
  chatting.add(key)
  try {
    await ai.checkLimit(req.user._id)
    const [settings, chat, script, paper] = await Promise.all([
      Settings.findOne({ userId: req.user._id }).lean(), Chat.findOne(chatFilter(req)).lean(),
      Script.findOne(chatFilter(req)).lean(), Paper.findById(req.params.id).lean(),
    ])
    const history = (chat?.messages ?? []).slice(-HISTORY).map((m) => ({
      role: m.role, content: m.content || `(I suggested a script edit: ${m.proposal?.reason})`,
    }))
    await ai.needKey(req.user._id, settings.chatModel, score.sample)
    const answer = await ai.call(req.user._id, '/chat', {
      user: String(req.user._id),
      paper: scripts.forPython(paper), model: settings.chatModel, script: script?.hook ? scripts.spoken(script) : null, speaker: await scripts.speakerOf(req.user._id),
      messages: [...history, { role: 'user', content: question }], web_url: config.webUrl,
    })

    res.set({ 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' })
    const reply = { role: 'assistant', content: '' }
    const usage = []
    let failed = false
    const send = (event) => res.write(`${JSON.stringify(event)}\n`)
    const handle = (line) => {
      const event = JSON.parse(line)
      if (event.type === 'usage') return usage.push(event)
      if (event.type === 'text') reply.content += event.text
      if (event.type === 'proposal') reply.proposal = { hook: event.hook, body: event.body, reason: event.reason }
      if (event.type === 'error') failed = true
      send(event)
    }
    try {
      let rest = ''
      const decoder = new TextDecoder()
      for await (const chunk of answer.body) {
        const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n')
        rest = lines.pop()
        lines.filter(Boolean).forEach(handle)
      }
    } catch (error) {
      console.warn('Chat stopped:', error.message)
      failed = true
      send({ type: 'error', message: 'The answer stopped halfway. Please ask again.' })
    }
    await ai.saveUsage(req.user._id, usage)
    if (!failed && (reply.content || reply.proposal)) {
      const saved = await Chat.findOneAndUpdate(
        chatFilter(req),
        { $push: { messages: { $each: [{ role: 'user', content: question }, reply] } }, $setOnInsert: { sample: Boolean(score.sample) } },
        { upsert: true, returnDocument: 'after' },
      ).lean()
      send({ type: 'saved', messages: saved.messages })
    }
    res.end()
  } finally {
    chatting.delete(key)
  }
})

/** Accept or reject a script edit that the chat suggested. */
api.post('/papers/:id/chat/:message/decision', async (req, res) => {
  const accept = req.body.accept === true
  const chat = await Chat.findOne(chatFilter(req))
  const message = chat?.messages.find((m) => String(m._id) === req.params.message)
  if (!message?.proposal || message.decision) throw new HttpError(409, 'This suggestion was already answered.')
  let script = await Script.findOne(chatFilter(req)).lean()
  if (accept) {
    if (!script?.hook) throw new HttpError(409, 'There is no script to change.')
    script = (await scripts.edit(req.user._id, script, { ...message.proposal, source: 'chat' })).toObject()
  }
  message.decision = accept ? 'accepted' : 'rejected'
  await chat.save()
  res.json({ script: scriptView(script), chat: chat.messages })
})

api.delete('/papers/:id/chat', async (req, res) => {
  await Chat.deleteOne(chatFilter(req))
  res.status(204).end()
})

// ---------- runs ----------

function runView(run) {
  const done = Object.keys(run.fetched ?? {}).length
  const left = run.candidates.length - run.rated.length
  let progress = 'Waking up the AI service'
  if (run.waiting || done) progress = `Reading ${SOURCE_NAMES[run.waiting?.source] ?? 'the paper sources'}`
  if (run.merged) progress = left > 0 ? `Rating new papers, ${left} to go` : 'Checking what people talk about'
  if (run.picked) progress = 'Writing the briefs'
  return {
    id: run._id, status: run.status, trigger: run.trigger, sample: Boolean(run.sample), startedAt: run.createdAt, finishedAt: run.finishedAt,
    found: run.candidates.length, listed: run.picked?.length ?? 0, notes: run.notes, error: run.error, progress,
  }
}

api.get('/runs', async (req, res) => {
  const runs = await Run.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(60).lean()
  res.json(runs.map(runView))
})

api.post('/runs', async (req, res) => {
  await ai.checkLimit(req.user._id)
  if ((await ai.access(req.user._id)).sample) throw new HttpError(400, ai.NO_KEY)
  res.status(202).json(runView((await startRun(req.user._id, 'manual')).toObject()))
})

// ---------- trends ----------

const WEEK = 7 * 86_400_000
const MIN_VIDEOS = 15

api.get('/trends', async (req, res) => {
  const userId = req.user._id
  const weeks = Math.min(Math.max(Number.parseInt(req.query.weeks, 10) || 12, 4), 26)
  const start = Date.now() - weeks * WEEK
  const field = ratedIn(fieldOf(await Settings.findOne({ userId }).lean()))
  const [scores, runs, posted, weights] = await Promise.all([
    Score.find({ userId, field, relevance: { $gte: MIN_RELEVANCE }, createdAt: { $gte: new Date(start) } }, 'tags createdAt').lean(),
    Run.countDocuments({ userId, status: 'done' }),
    Script.find({ userId, status: 'posted', views: { $ne: null } }).populate('paper', PAPER_FIELDS).lean(),
    weightsOf(userId),
  ])
  const tags = new Map()
  for (const { tags: names, createdAt } of scores) {
    const week = Math.min(weeks - 1, Math.floor((createdAt - start) / WEEK))
    for (const name of names) {
      if (!tags.has(name)) tags.set(name, Array(weeks).fill(0))
      tags.get(name)[week] += 1
    }
  }
  const sum = (list) => list.reduce((a, b) => a + b, 0)
  const topics = [...tags]
    .map(([name, counts]) => ({ name, counts, total: sum(counts), change: sum(counts.slice(-2)) - sum(counts.slice(-4, -2)) }))
    .sort((a, b) => b.change - a.change || b.total - a.total)
  const known = new Map((await Score.find({ userId, paper: { $in: posted.map((s) => s.paper._id) } }).lean()).map((s) => [String(s.paper), s]))
  const videos = posted.flatMap((s) => {
    const score = known.get(String(s.paper._id))
    return score ? [{ title: s.paper.title, views: s.views, total: row({ ...score, paper: s.paper }, weights).total }] : []
  })
  res.json({ weeks, runs, from: new Date(start), topics, videos, videosNeeded: MIN_VIDEOS })
})

// ---------- settings ----------

const fieldView = ({ id, name, about, description, thin, areas, topics }) => ({
  id, name, about, description: description ?? '', thin: Boolean(thin), areas: areas.map((a) => a.name), topics: topics.slice(0, 8),
})

async function settingsView(userId) {
  const [s, runs, spent, picks, has, endings] = await Promise.all([
    Settings.findOne({ userId }).lean(), finishedRuns(userId), ai.spentThisMonth(userId),
    Event.find({ userId, type: 'compare', 'data.sample': { $ne: true } }).lean(),
    ai.access(userId), keyEndings(userId),
  ])
  const wins = {}
  for (const { data } of picks) {
    for (const [id, won] of [[data.winner, 1], [data.loser, 0]]) {
      wins[id] ??= { model: modelName(id), won: 0, of: 0 }
      wins[id].won += won
      wins[id].of += 1
    }
  }
  // Never the key itself. `shared`: the owner's key from the environment.
  const keys = Object.entries(PROVIDERS).map(([provider, name]) => ({
    provider, name, ending: endings[provider] ?? null, shared: has[provider] && !endings[provider],
  }))
  const { _id, __v, userId: _u, createdAt, updatedAt, ...values } = s
  const field = fieldOf(s)
  return {
    // lean() skips the schema defaults, and older accounts don't have these fields.
    scriptStyle: HOME, ownStructure: '', animationModel: 'claude-sonnet-5-6', voice: null, ...values, field: fieldView(field), weights: s.weights ?? defaultWeights(runs), customWeights: Boolean(s.weights), spent, wins: Object.values(wins), keys,
    models: MODELS, briefModels: BRIEF_MODELS, styles: STYLES, fields: FIELDS.map(fieldView),
    defaults: { keywords: field.keywords, rubric: field.rubric, weights: defaultWeights(runs) },
  }
}

const CHECKS = {
  runDay: (v) => oneOf(v, [0, 1, 2, 3, 4, 5, 6], 'Choose a day.'),
  runTime: (v) => {
    if (typeof v !== 'string' || !validRunTime(v)) throw new HttpError(400, 'Choose a time between 07:00 and 01:00.')
    return v
  },
  timezone: (v) => oneOf(v, [...Intl.supportedValuesOf('timeZone'), 'UTC'], 'Unknown time zone.'),
  keywords: (v) => {
    const list = Array.isArray(v) ? [...new Set(v.map((k) => String(k).trim()).filter(Boolean))] : []
    if (!list.length || list.length > 40 || list.some((k) => k.length > 60)) throw new HttpError(400, 'Use 1 to 40 keywords of up to 60 characters.')
    return list
  },
  rubric: (v) => text(v, 4000, 'Describe what is relevant, in up to 4,000 characters.'),
  weights: (v) => {
    if (v === null) return null
    const names = ['appeal', 'relevance', 'buzz', 'citations']
    if (!names.every((n) => Number.isFinite(v?.[n]) && v[n] >= 0 && v[n] <= 100) || !names.some((n) => v[n] > 0)) {
      throw new HttpError(400, 'At least one part of the score needs some weight.')
    }
    return Object.fromEntries(names.map((n) => [n, v[n]]))
  },
  briefModel: (v) => oneOf(v, BRIEF_MODELS.map((m) => m.id), 'Choose a model from the list.'),
  scriptModel: (v) => oneOf(v, MODELS.map((m) => m.id), 'Choose a model from the list.'),
  reviewModel: (v) => oneOf(v, MODELS.map((m) => m.id), 'Choose a model from the list.'),
  chatModel: (v) => oneOf(v, MODELS.map((m) => m.id), 'Choose a model from the list.'),
  animationModel: (v) => oneOf(v, MODELS.map((m) => m.id), 'Choose a model from the list.'),
  monthlyLimit: (v) => {
    if (!Number.isFinite(v) || v < 0 || v > 1000) throw new HttpError(400, 'Choose a limit between $0 and $1,000.')
    return v
  },
  geminiFree: (v) => v === true,
  learnFromScripts: (v) => v === true,
}

api.put('/settings', async (req, res) => {
  const update = Object.fromEntries(Object.entries(req.body).filter(([k]) => k in CHECKS).map(([k, v]) => [k, CHECKS[k](v)]))
  await Settings.updateOne({ userId: req.user._id }, { $set: update })
  res.json(await settingsView(req.user._id))
})

api.use((_req, _res, next) => next(new HttpError(404, 'Not found.')))
