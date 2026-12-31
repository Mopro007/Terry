/**
 * The owner's view of everyone who uses Terry: how many people, their status and how much they use it.
 * It only counts. Keys (even their last characters), papers, scripts, chats and settings must never be in these answers.
 */
import express from 'express'
import mongoose from 'mongoose'
import { access } from './ai.js'
import { modelName } from './config.js'
import { AiKey, Chat, Report, Run, Script, Session, Usage, User } from './db.js'
import { HttpError } from './errors.js'
import { PROVIDERS } from './keys.js'
import { stepOf } from './onboarding.js'
import { stopRuns } from './runs.js'

const DAY = 86_400_000
const WEEK = 7 * DAY
const WEEKS = 8
const PERIOD = 30 // days

export const admin = express.Router()

/** One aggregation result a person, by their id. */
const byPerson = async (model, ...stages) => new Map((await model.aggregate(stages)).map((r) => [String(r._id), r]))
const real = { sample: { $ne: true } }
const count = { _id: '$userId', n: { $sum: 1 } }

function weekly(dates, now) {
  const counts = Array(WEEKS).fill(0)
  for (const date of dates) {
    const ago = Math.max(0, Math.floor((now - date) / WEEK))
    if (ago < WEEKS) counts[WEEKS - 1 - ago] += 1
  }
  return counts
}

function statusOf({ suspendedAt, seen, step }, now) {
  if (suspendedAt) return 'suspended'
  if (step) return 'setup'
  return seen && now - seen < WEEK ? 'active' : 'quiet'
}

async function view(now = Date.now()) {
  const recent = { createdAt: { $gte: new Date(now - PERIOD * DAY) } }
  const [users, owned, sessions, runs, scripts, questions, usage, work, models, requests, weekRuns, failedRuns, newReports] = await Promise.all([
    User.find({}, '-passwordHash').lean(),
    AiKey.find({}, 'userId provider').lean(),
    // Accounts from before lastSeenAt: when they last signed in.
    byPerson(Session, { $group: { _id: '$userId', at: { $max: '$createdAt' } } }),
    byPerson(Run, { $match: { ...real, status: 'done' } }, { $group: count }),
    byPerson(Script, { $match: { ...real, hook: { $exists: true } } }, { $group: count }),
    byPerson(Chat, { $match: real }, { $unwind: '$messages' }, { $match: { 'messages.role': 'user' } }, { $group: count }),
    byPerson(Usage, { $match: recent }, { $group: { ...count, cost: { $sum: '$cost' } } }),
    Usage.aggregate([{ $match: recent }, { $group: { _id: '$job', n: { $sum: 1 }, cost: { $sum: '$cost' } } }, { $sort: { n: -1, _id: 1 } }]),
    Usage.aggregate([{ $match: recent }, { $group: { _id: '$model', n: { $sum: 1 }, cost: { $sum: '$cost' } } }, { $sort: { n: -1, _id: 1 } }]),
    Usage.find({ createdAt: { $gte: new Date(now - WEEKS * WEEK) } }, 'createdAt').lean(),
    Run.countDocuments({ ...real, createdAt: { $gte: new Date(now - WEEK) } }),
    Run.countDocuments({ ...real, status: 'failed', createdAt: { $gte: new Date(now - WEEK) } }),
    Report.countDocuments({ status: 'new' }),
  ])
  // The owner's keys can also be in terry-ai's environment.
  const owner = users.find((u) => u.owner)
  const steps = new Map(await Promise.all(users.map(async (u) => [String(u._id), await stepOf(u)])))
  const shared = owner ? await access(owner._id) : {}

  const people = users.map((u) => {
    const id = String(u._id)
    const has = new Set(owned.filter((k) => String(k.userId) === id).map((k) => k.provider))
    const keys = Object.keys(PROVIDERS).filter((p) => has.has(p) || (u.owner && shared[p])).map((p) => PROVIDERS[p])
    const step = steps.get(id)
    const seen = u.lastSeenAt ?? sessions.get(id)?.at ?? null
    return {
      id, email: u.email, owner: Boolean(u.owner), joinedAt: u.createdAt, seenAt: seen, keys, step, status: statusOf({ ...u, seen, step }, now),
      searches: runs.get(id)?.n ?? 0, scripts: scripts.get(id)?.n ?? 0, questions: questions.get(id)?.n ?? 0,
      requests: usage.get(id)?.n ?? 0, cost: usage.get(id)?.cost ?? 0,
    }
  }).sort((a, b) => (b.seenAt ?? 0) - (a.seenAt ?? 0))

  const seenWithin = (time) => people.filter((p) => p.seenAt && now - p.seenAt < time).length
  const line = (name) => (r) => ({ name: name(r._id), requests: r.n, cost: r.cost })
  return {
    from: new Date(now - WEEKS * WEEK), period: PERIOD, people,
    totals: {
      people: people.length, today: seenWithin(DAY), week: seenWithin(WEEK), withKey: people.filter((p) => p.keys.length).length,
      suspended: people.filter((p) => p.status === 'suspended').length,
    },
    joined: weekly(users.map((u) => u.createdAt), now), requests: weekly(requests.map((r) => r.createdAt), now),
    work: work.map(line((job) => job || 'Other')), models: models.map(line((id) => (id ? modelName(id) : 'Other'))),
    runs: { all: weekRuns, failed: failedRuns }, newReports,
  }
}

admin.get('/', async (_req, res) => res.json(await view()))

/** Suspending keeps all their data. It signs them out everywhere and stops their runs and AI requests. */
admin.put('/people/:id/suspended', async (req, res) => {
  const { id } = req.params
  if (typeof req.body.suspended !== 'boolean') throw new HttpError(400, 'Say whether to suspend or restore this account.')
  const user = mongoose.isObjectIdOrHexString(id) && (await User.findById(id, 'owner').lean())
  if (!user) throw new HttpError(404, 'This account does not exist.')
  if (user.owner) throw new HttpError(400, 'You can’t suspend your own account.')
  if (req.body.suspended) {
    await User.updateOne({ _id: id, suspendedAt: null }, { suspendedAt: new Date() })
    await Promise.all([Session.deleteMany({ userId: id }), stopRuns(id)])
  } else {
    await User.updateOne({ _id: id }, { $unset: { suspendedAt: 1 } })
  }
  res.json(await view())
})
