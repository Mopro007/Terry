import fs from 'node:fs'
import path from 'node:path'
import mongoose from 'mongoose'
import { config, ROOT } from './config.js'
import { FIRST_FIELD } from './fields.js'

const { Schema } = mongoose
const { ObjectId, Mixed } = Schema.Types
const owner = { type: ObjectId, ref: 'User', required: true, index: true }
const paperRef = { type: ObjectId, ref: 'Paper', required: true }
const model = (name, fields, options = {}) =>
  mongoose.model(name, new Schema(fields, { timestamps: true, minimize: false, ...options }))

export const User = model('User', {
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  // The owner set Terry up. Only the owner can use the AI keys from the environment.
  owner: { type: Boolean, default: false },
  lastSeenAt: Date, // when they last used Terry, at most ten minutes behind
  suspendedAt: Date, // set by the owner: no sign-in, no runs and no AI until it is removed
  signupIp: { type: String, index: true }, // hashed, for the daily limit on new accounts
  terms: { type: Mixed, default: null }, // { version, at }: the terms this person agreed to
})
// Two people opening a new Terry at once must not both become the owner.
User.schema.index({ owner: 1 }, { unique: true, name: 'one_owner', partialFilterExpression: { owner: true } })

/** Someone's own AI key, encrypted. Kept apart from Settings, so no export or settings page can include it. */
export const AiKey = model('AiKey', {
  userId: owner,
  provider: { type: String, enum: ['claude', 'gemini', 'openai'], required: true },
  secret: { type: String, required: true },
  ending: String, // the last four characters, to recognize the key
})
AiKey.schema.index({ userId: 1, provider: 1 }, { unique: true })

export const Session = model('Session', {
  tokenHash: { type: String, required: true, unique: true },
  userId: owner,
  expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
})

/** A code sent by email. `email` is kept for a day, to limit how many codes one address or device can ask for. */
export const Code = model('Code', {
  email: { type: String, required: true, index: true },
  purpose: { type: String, enum: ['signup', 'password'], required: true },
  hash: { type: String, required: true },
  ip: { type: String, index: true }, // hashed
  tries: { type: Number, default: 0 },
  used: { type: Boolean, default: false },
  expiresAt: { type: Date, required: true },
})
Code.schema.index({ createdAt: 1 }, { expireAfterSeconds: 86_400 })

/** One entry for each email sent in the last day, for the daily limits. */
export const Mail = model('Mail', { kind: String, to: String })
Mail.schema.index({ createdAt: 1 }, { expireAfterSeconds: 86_400 })

export const Settings = model('Settings', {
  userId: { ...owner, unique: true },
  runDay: { type: Number, default: 0 }, // 0 is Sunday
  runTime: { type: String, default: '08:00' },
  timezone: { type: String, default: 'Asia/Baghdad' },
  // { id } of a ready field, or everything about one the person described. null: not chosen, which means the first one.
  field: { type: Mixed, default: null },
  keywords: { type: [String], default: () => [...FIRST_FIELD.keywords] },
  rubric: { type: String, default: FIRST_FIELD.rubric },
  // { about, sample }: how the person talks. null: not asked yet, or the owner, whose voice is built in.
  voice: { type: Mixed, default: null },
  weights: { type: Mixed, default: null }, // null: the plan's weights, which change after four weeks
  briefModel: { type: String, default: 'auto' },
  scriptModel: { type: String, default: 'claude-opus-5-6' },
  reviewModel: { type: String, default: 'claude-opus-5-6' },
  chatModel: { type: String, default: 'claude-sonnet-5-6' },
  animationModel: { type: String, default: 'claude-sonnet-5-6' },
  monthlyLimit: { type: Number, default: 10 }, // US dollars
  geminiFree: { type: Boolean, default: true },
  credits: { type: Mixed, default: () => ({}) }, // provider -> { amount, at }: what the person said they have, and when
  learnFromScripts: { type: Boolean, default: true },
  // The last choice, offered again next time. The own structure stays even after another style is picked.
  scriptStyle: { type: String, default: 'honest' },
  ownStructure: { type: String, default: '' },
})

/** Facts about a paper. They are the same for every user. */
export const Paper = model('Paper', {
  arxivId: { type: String, index: { unique: true, partialFilterExpression: { arxivId: { $type: 'string' } } } },
  doi: { type: String, index: { unique: true, partialFilterExpression: { doi: { $type: 'string' } } } },
  titleKey: { type: String, index: true },
  title: { type: String, required: true },
  source: String,
  authors: [String],
  abstract: String,
  url: String,
  license: String,
  publishedAt: Date,
  upvotes: { type: Number, default: 0 },
  stars: { type: Number, default: 0 },
  hackerNews: Number,
  citations: Number,
  sample: Boolean,
})

/** What Terry and one user think of a paper. */
export const Score = model(
  'Score',
  {
    userId: owner,
    paper: paperRef,
    firstRun: { type: ObjectId, ref: 'Run' },
    relevance: Number,
    relevanceReason: String,
    appeal: Number,
    appealReason: String,
    field: String, // which field it was rated for; nothing on ratings from before people could choose
    area: String, // the part of that field, or 'other'
    part: { type: Mixed, default: null }, // the same part as { name, shape }
    tags: [String],
    brief: String,
    rating: { type: Number, default: 0 },
    dismissed: { type: Boolean, default: false },
    // One entry for each run that listed the paper.
    lists: [{ _id: false, run: ObjectId, buzz: Number, citations: Number, rising: Boolean }],
    // Raw buzz at the last check, to notice papers that take off later.
    lastBuzz: { type: Number, default: 0 },
    sample: Boolean,
  },
)
Score.schema.index({ userId: 1, paper: 1 }, { unique: true })
Score.schema.index({ userId: 1, 'lists.run': 1 })

export const Script = model('Script', {
  userId: owner,
  paper: paperRef,
  status: { type: String, enum: ['none', 'pick', 'draft', 'approved', 'filmed', 'posted', 'dismissed'], default: 'none' },
  // The work in progress, if any. The old text stays usable meanwhile.
  job: { type: Mixed, default: null },
  drafts: { type: [Mixed], default: [] }, // two anonymous drafts waiting for a pick
  note: String,
  model: String,
  style: { type: Mixed, default: null }, // { id, name, structure }, kept so a rewrite follows the same structure
  hook: String,
  body: String,
  claims: { type: [Mixed], default: [] },
  unsourcedNumbers: { type: [String], default: [] },
  pronunciations: { type: [Mixed], default: [] },
  captions: { type: Mixed, default: null },
  fullText: Boolean,
  review: { type: Mixed, default: null },
  versions: { type: [Mixed], default: [] },
  views: Number,
  postedAt: Date,
  sample: Boolean,
})
Script.schema.index({ userId: 1, paper: 1 }, { unique: true })

export const Chat = model('Chat', {
  userId: owner,
  paper: paperRef,
  messages: [{ role: String, content: String, proposal: Mixed, decision: String, at: { type: Date, default: Date.now } }],
  sample: Boolean,
})
Chat.schema.index({ userId: 1, paper: 1 }, { unique: true })

export const Run = model('Run', {
  userId: owner,
  status: { type: String, enum: ['running', 'done', 'failed'], default: 'running', index: true },
  trigger: { type: String, enum: ['schedule', 'manual', 'first'] },
  sample: Boolean,
  days: { type: Number, default: 8 },
  fetched: { type: Mixed, default: () => ({}) }, // source -> number of papers, or an error text
  candidates: { type: [ObjectId], default: [] }, // new papers to rate
  rechecks: { type: [ObjectId], default: [] }, // older papers whose buzz is read again
  merged: { type: Boolean, default: false },
  rated: { type: [ObjectId], default: [] },
  signalled: { type: [ObjectId], default: [] },
  picked: { type: [ObjectId], default: null },
  briefed: { type: [ObjectId], default: [] },
  waiting: { type: Mixed, default: null }, // the step that Python works on now
  failures: { type: Mixed, default: () => ({}) },
  notes: { type: [String], default: [] },
  error: String,
  kicks: { type: Number, default: 0 },
  lastSeenAt: { type: Date, default: Date.now },
  finishedAt: Date,
})
// Only one run at a time, even if two pings arrive together.
Run.schema.index({ userId: 1 }, { unique: true, name: 'one_running', partialFilterExpression: { status: 'running' } })

/** Raw papers of a run, kept until every source has answered. */
export const Found = model('Found', { run: { type: ObjectId, index: true }, papers: [Mixed] })

export const Usage = model('Usage', {
  userId: owner,
  job: String,
  model: String,
  inputTokens: Number,
  outputTokens: Number,
  cost: Number,
})
Usage.schema.index({ userId: 1, createdAt: 1 })
Usage.schema.index({ createdAt: 1 }) // the owner's statistics

/** What the user did, for learning later: ratings, dismissals, edits and comparison picks. */
export const Event = model('Event', { userId: owner, type: { type: String }, paper: ObjectId, data: Mixed })

export const REPORT_STATUS = ['new', 'working', 'fixed', 'closed']
/** A problem someone reported on the About page. */
export const Report = model('Report', {
  userId: owner,
  text: { type: String, required: true },
  place: String, // the part of Terry
  device: String, // as shown to the person before sending
  browser: String,
  status: { type: String, enum: REPORT_STATUS, default: 'new' },
})
Report.schema.index({ createdAt: -1 })

const MODELS = [User, AiKey, Session, Code, Mail, Settings, Paper, Score, Script, Chat, Run, Found, Usage, Event, Report]
export const PERSONAL = { Settings, Score, Script, Chat, Run, Usage, Event, Report }

let local = null

/** Without MONGODB_URI, Terry starts its own MongoDB and keeps the data in .data/. */
async function startLocalMongo() {
  const { MongoMemoryServer } = await import('mongodb-memory-server-core')
  const dbPath = path.join(ROOT, '.data', 'mongodb')
  fs.mkdirSync(dbPath, { recursive: true })
  console.log('Starting a local MongoDB. The first start downloads it, which can take a few minutes.')
  local = await MongoMemoryServer.create({ instance: { dbPath, storageEngine: 'wiredTiger', dbName: 'terry' } })
  return local.getUri('terry')
}

/** Until 2026-12-31 this index allowed only one account. createIndexes() does not replace an old index. */
async function dropSingleAccountIndex() {
  const indexes = await User.collection.indexes().catch((error) => {
    if (error.codeName === 'NamespaceNotFound') return [] // a new database
    throw error
  })
  if (indexes.some((i) => i.name === 'owner_1')) await User.collection.dropIndex('owner_1')
}

export async function connect(uri = config.mongoUri) {
  mongoose.set('strictQuery', true)
  await mongoose.connect(uri || (await startLocalMongo()), { serverSelectionTimeoutMS: 15_000 })
  await dropSingleAccountIndex()
  // Unique indexes carry real rules here, so they must exist before the first request.
  for (const m of MODELS) await m.createIndexes()
}

export async function disconnect() {
  await mongoose.disconnect()
  await local?.stop({ doCleanup: false })
}
