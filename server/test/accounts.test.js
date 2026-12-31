/** Two people in one Terry: the owner, whose keys are in terry-ai's environment, and Ada, who was invited. */
import { MongoMemoryServer } from 'mongodb-memory-server-core'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { draft, startApp, until } from './helpers.js'

const PASSWORD = 'a long password'
const ADAS_KEY = 'sk-ant-adas-own-secret-key-1234'
let t, runs, ada, invite, owner, guest, adasPaper

beforeAll(async () => {
  t = await startApp()
  runs = await import('../runs.js')
  await t.agent.post('/api/setup').send({ email: 'moe@example.com', password: PASSWORD }).expect(201)
  owner = await t.db.User.findOne({ email: 'moe@example.com' }).lean()
  await runs.checkAi()
  ada = request.agent(t.app)
})
afterAll(() => t.stop())

const papers = (source) => (source === 'arxiv' ? [1, 2].map((n) => ({
  source, arxivId: `2612.0000${n}`, title: `Paper ${n}`, authors: ['A'], abstract: 'One. Two.', url: 'https://arxiv.org', publishedAt: '2026-12-20T00:00:00Z', nicheMatch: true,
})) : [])

/** Plays Python for one run and returns every task it was given. */
async function work(runId) {
  const tasks = []
  for (;;) {
    const { body: task } = await t.internal('get', `/runs/${runId}/next`)
    if (!task.step) return tasks
    tasks.push(task)
    const list = task.papers ?? []
    const result = {
      fetch: () => ({ papers: papers(task.source) }),
      rate: () => ({ ratings: list.map((p) => ({ key: p.key, relevance: 90, appeal: 80, area: 'core', tags: [] })), usage: [{ job: 'Rate papers', model: 'claude-haiku-5-5', cost: 0.5 }] }),
      signals: () => ({ signals: list.map((p) => ({ key: p.key, hackerNews: 7 })) }),
      brief: () => ({ briefs: list.map((p) => ({ key: p.key, brief: 'B' })) }),
    }[task.step]()
    await t.internal('post', `/runs/${runId}/steps/${task.step}`, { result }).expect(200)
  }
}
const runningOf = (user) => t.db.Run.findOne({ userId: user._id, status: 'running' }).lean()
const decided = (id) => until(async () => (await t.db.Run.findById(id).lean()).sample !== undefined)
/** Asks for animations as Ada and waits until the plan has this state. */
async function plan(state) {
  t.ai.answers.animations = () => ({ result: { scenes: [] }, usage: [] })
  const words = ['Your', 'brain', 'uses', 'twenty', 'watts.'].map((text, i) => ({ text, start: i, end: i + 0.8 }))
  const { body } = await ada.post('/api/animations').send({ words }).expect(202)
  return until(async () => {
    const { body: job } = await ada.get(`/api/animations/${body.id}`)
    return job.state === state && job
  })
}
const callsTo = (url) => t.ai.calls.filter((c) => c.url === url)

describe('invite', () => {
  it('is closed until the owner makes a link', async () => {
    await ada.post('/api/signup').send({ email: 'ada@example.com', password: PASSWORD }).expect(403)
    await ada.post('/api/signup').send({ email: 'ada@example.com', password: PASSWORD, invite: { $ne: '' } }).expect(403)
    invite = (await t.agent.post('/api/invite').expect(200)).body.code
    expect(invite.length).toBeGreaterThan(20)
    await ada.post('/api/signup').send({ email: 'ada@example.com', password: PASSWORD, invite: `${invite}x` }).expect(403)
  })
  it('lets people in with their own time zone, never as an owner', async () => {
    const { body } = await ada.post('/api/signup').send({ email: 'Ada@example.com', password: PASSWORD, invite, timezone: 'Europe/London', owner: true }).expect(201)
    expect(body).toEqual({ user: { email: 'ada@example.com', owner: false }, ai: { sample: true, checking: false } })
    guest = await t.db.User.findOne({ email: 'ada@example.com' }).lean()
    expect(guest.owner).toBe(false)
    expect((await ada.get('/api/settings')).body.timezone).toBe('Europe/London')
    await request(t.app).post('/api/signup').send({ email: 'moe@example.com', password: PASSWORD, invite }).expect(409)
    const bob = await request(t.app).post('/api/signup').send({ email: 'bob@example.com', password: PASSWORD, invite, timezone: 'Mars/Base' }).expect(201)
    expect(bob.body.user.owner).toBe(false)
    await t.db.User.deleteOne({ email: 'bob@example.com' })
    await t.db.Run.deleteMany({ userId: { $nin: [owner._id, guest._id] } })
  })
  it('belongs to the owner', async () => {
    for (const method of ['get', 'post', 'delete']) await ada[method]('/api/invite').expect(403)
    expect((await t.agent.get('/api/invite')).body).toEqual({ code: invite, people: 1 })
    const { code } = (await t.agent.post('/api/invite')).body
    await request(t.app).post('/api/signup').send({ email: 'eve@example.com', password: PASSWORD, invite }).expect(403)
    await t.agent.delete('/api/invite').expect(200)
    await request(t.app).post('/api/signup').send({ email: 'eve@example.com', password: PASSWORD, invite: code }).expect(403)
  })
})

describe('whose key pays', () => {
  it('gives an invited person samples, never the owner’s keys', async () => {
    const run = await runningOf(guest)
    await decided(run._id)
    const tasks = await work(run._id)
    expect((await t.db.Run.findById(run._id)).sample).toBe(true)
    expect(tasks.map((x) => x.step)).toContain('rate')
    for (const { keys } of tasks) expect(keys).toEqual({ owner: false })
    // Example numbers stay out of the shared facts.
    expect(await t.db.Paper.countDocuments({ hackerNews: 7 })).toBe(0)
    await ada.post('/api/runs').expect(400)
    expect((await ada.get('/api/settings')).body.keys).toEqual([
      { provider: 'claude', name: 'Claude', ending: null, shared: false }, { provider: 'gemini', name: 'Gemini', ending: null, shared: false },
      { provider: 'openai', name: 'OpenAI', ending: null, shared: false },
    ])
  })
  it('uses the owner’s keys for the owner', async () => {
    const run = await runningOf(owner)
    await decided(run._id)
    for (const { keys } of await work(run._id)) expect(keys).toEqual({ owner: true })
    expect(await t.db.Paper.countDocuments({ hackerNews: 7 })).toBe(2)
    expect((await t.agent.get('/api/settings')).body.keys[0]).toMatchObject({ ending: null, shared: true })
  })
  it('checks and encrypts a key, and never shows it again', async () => {
    await ada.put('/api/keys/claude').send({ key: 'short' }).expect(400)
    await ada.put('/api/keys/claude').send({ key: `${ADAS_KEY}-wrong` }).expect(502)
    await ada.put('/api/keys/other').send({ key: ADAS_KEY }).expect(400)
    expect(await t.db.AiKey.countDocuments()).toBe(0)
    const { text, body } = await ada.put('/api/keys/claude').send({ key: ` ${ADAS_KEY}\n` }).expect(200)
    expect(body.keys[0]).toMatchObject({ ending: '1234', shared: false })
    const saved = JSON.stringify(await t.db.AiKey.find().lean())
    for (const place of [text, saved, (await ada.get('/api/export')).text, (await ada.get('/api/session')).text]) expect(place).not.toContain('adas-own')
  })
  it('replaces the samples with a real run on her own key', async () => {
    const run = await runningOf(guest)
    expect(run.trigger).toBe('first')
    await decided(run._id)
    const tasks = await work(run._id)
    expect((await t.db.Run.findById(run._id)).sample).toBe(false)
    for (const { keys } of tasks) expect(keys).toEqual({ claude: ADAS_KEY, owner: false })
    adasPaper = (await ada.get('/api/papers')).body.papers[0].id
  })
  it('sends her key with scripts, reviews, rewrites and chat', async () => {
    t.ai.calls.length = 0
    t.ai.answers = {
      script: () => ({ result: draft('Hook'), usage: [{ job: 'Write script', model: 'claude-opus-5-6', cost: 0.3 }] }),
      rewrite: () => ({ result: draft('New') }), review: () => ({ result: { verdict: 'Fine', issues: [] } }), chat: [{ type: 'text', text: 'Yes' }],
    }
    const idle = () => until(async () => {
      const { script } = (await ada.get(`/api/papers/${adasPaper}`)).body
      return script?.job === null && script
    })
    await ada.post(`/api/papers/${adasPaper}/scripts`).send({ models: ['claude-opus-5-6'] }).expect(202)
    const script = await idle()
    await ada.post(`/api/scripts/${script.id}/rewrite`).send({ instruction: 'Shorter' }).expect(202)
    await idle()
    await ada.post(`/api/papers/${adasPaper}/chat`).send({ question: 'Why?' }).expect(200)
    for (const url of ['/script', '/rewrite', '/review', '/chat']) {
      expect(callsTo(url).length).toBeGreaterThan(0)
      for (const { body } of callsTo(url)) expect(body.keys).toEqual({ claude: ADAS_KEY, owner: false })
    }
    expect(callsTo('/chat')[0].body.user).toBe(String(guest._id))
    await ada.post(`/api/papers/${adasPaper}/scripts`).send({ models: ['gemini-4-hydrogen'] }).expect(400)
  })
  it('sends her key with animations', async () => {
    await plan('done')
    expect(callsTo('/animations').at(-1).body.keys).toEqual({ claude: ADAS_KEY, owner: false })
  })
  it('counts her cost as hers', async () => {
    expect((await ada.get('/api/settings')).body.spent).toBeCloseTo(0.8 + 0.5) // samples cost nothing in real life; the fake bills them
    expect((await t.agent.get('/api/settings')).body.spent).toBeCloseTo(0.5)
  })
  it('stops when she removes her key, instead of using another one', async () => {
    const run = await runs.startRun(guest._id, 'manual')
    await decided(run._id)
    await ada.delete('/api/keys/claude').expect(200)
    expect(await work(run._id)).toEqual([])
    expect(await t.db.Run.findById(run._id).lean()).toMatchObject({ status: 'failed', error: expect.stringMatching(/your own AI key/) })
    t.ai.calls.length = 0
    expect((await plan('failed')).error).toMatch(/your own AI key/)
    expect(callsTo('/animations')).toEqual([])
    await ada.post(`/api/papers/${adasPaper}/scripts`).send({ models: ['claude-opus-5-6'] }).expect(400)
    await ada.post(`/api/papers/${adasPaper}/chat`).send({ question: 'Why?' }).expect(400)
    expect(t.ai.calls).toEqual([])
    await t.db.User.updateMany({}, { $set: { createdAt: new Date(0) } }, { timestamps: false, overwriteImmutable: true })
    await t.db.Run.updateMany({}, { $set: { createdAt: new Date(1) } }, { timestamps: false, overwriteImmutable: true })
    await runs.tick()
    expect((await t.db.Run.find({ trigger: 'schedule' }).lean()).map((r) => String(r.userId))).toEqual([String(owner._id)])
  })
  it('switches the models of someone who has only a Gemini key', async () => {
    const { body } = await ada.put('/api/keys/gemini').send({ key: 'AIza-adas-gemini-key-5678' }).expect(200)
    for (const job of ['scriptModel', 'reviewModel', 'chatModel', 'animationModel']) expect(body[job]).toBe('gemini-4-hydrogen')
    await plan('done')
    expect(callsTo('/animations').at(-1).body).toMatchObject({ model: 'gemini-4-hydrogen', keys: { owner: false } })
    await ada.put('/api/settings').send({ animationModel: 'claude-opus-5-6' }).expect(200)
    expect((await plan('failed')).error).toMatch(/Claude Opus 5.6 needs your own Claude API key/)
    await ada.put('/api/settings').send({ animationModel: 'claude-haiku-9' }).expect(400)
    // An account from before this setting.
    await t.db.Settings.collection.updateOne({ userId: guest._id }, { $unset: { animationModel: 1 } })
    await plan('done')
    expect(callsTo('/animations').at(-1).body.model).toBe('gemini-4-hydrogen')
  })
  it('works with only an OpenAI key, and leaves working choices alone', async () => {
    const jobs = ['scriptModel', 'reviewModel', 'chatModel', 'animationModel']
    await ada.put('/api/keys/openai').send({ key: 'sk-proj-adas-openai-key-9012' }).expect(200)
    await ada.delete('/api/keys/gemini').expect(200)
    const { body } = await ada.put('/api/keys/openai').send({ key: 'sk-proj-adas-openai-key-9012' }).expect(200)
    for (const job of jobs) expect(body[job]).toBe('gpt-6.2-sol')
    await ada.post(`/api/papers/${adasPaper}/chat`).send({ question: 'Why?' }).expect(200)
    expect(callsTo('/chat').at(-1).body).toMatchObject({ model: 'gpt-6.2-sol', keys: { openai: 'sk-proj-adas-openai-key-9012', owner: false } })
    const after = await ada.put('/api/keys/gemini').send({ key: 'AIza-adas-gemini-key-5678' }).expect(200)
    for (const job of jobs) expect(after.body[job]).toBe('gpt-6.2-sol')
    await ada.delete('/api/keys/openai').expect(200)
  })
  it('does not accept a key copied from another account', async () => {
    const { readKeys } = await import('../keys.js')
    const { secret } = await t.db.AiKey.findOne({ userId: guest._id }).lean()
    await t.db.AiKey.create({ userId: owner._id, provider: 'gemini', secret })
    expect(await readKeys(owner._id)).toEqual({})
    expect(await readKeys(guest._id)).toEqual({ gemini: 'AIza-adas-gemini-key-5678' })
  })
})

describe('whose data', () => {
  it('keeps ratings, scripts, chats and settings apart', async () => {
    const script = (await ada.get(`/api/papers/${adasPaper}`)).body.script
    const mine = (await t.agent.get(`/api/papers/${adasPaper}`)).body // the same paper is in both lists
    expect([mine.script, mine.chat]).toEqual([null, []])
    await ada.patch(`/api/papers/${adasPaper}`).send({ rating: 5 }).expect(200)
    expect((await t.agent.get(`/api/papers/${adasPaper}`)).body.paper.rating).toBe(0)
    await t.agent.patch(`/api/scripts/${script.id}`).send({ hook: 'x', body: 'y' }).expect(404)
    await t.agent.post(`/api/scripts/${script.id}/rewrite`).send({ instruction: 'x' }).expect(404)
    expect((await t.agent.get('/api/scripts')).body).toEqual([])
    await ada.put('/api/settings').send({ keywords: ['bees'] }).expect(200)
    expect((await t.agent.get('/api/settings')).body.keywords).not.toContain('bees')
    expect(JSON.parse((await t.agent.get('/api/export')).text).script).toEqual([])
    const run = (await ada.get('/api/runs')).body[0].id
    expect((await t.agent.get(`/api/papers?run=${run}`)).body.papers).toEqual([])
  })
  it('lets the chat search only the papers of its user', async () => {
    await t.db.Score.deleteMany({ userId: owner._id })
    expect((await t.internal('get', `/library?user=${guest._id}&q=paper`)).body).toHaveLength(2)
    expect((await t.internal('get', `/library?user=${owner._id}&q=paper`)).body).toEqual([])
  })
})

describe('many people at once', () => {
  it('saves a paper once when two runs find it together, and starts at most two scheduled runs', async () => {
    await t.db.Run.deleteMany({})
    await t.db.Paper.deleteMany({})
    const both = await Promise.all([owner, guest].map((u) => t.db.Run.create({ userId: u._id, trigger: 'manual', sample: false })))
    for (const run of both) await t.db.Found.create({ run: run._id, papers: papers('arxiv') })
    await t.db.Run.updateMany({}, { $set: { fetched: { arxiv: 2, huggingface: 0, biorxiv: 0 } } })
    const tasks = await Promise.all(both.map((run) => t.internal('get', `/runs/${run._id}/next`).expect(200)))
    expect(tasks.map(({ body }) => body.papers.length)).toEqual([2, 2])
    expect(await t.db.Paper.countDocuments()).toBe(2)
    await t.db.User.updateMany({}, { $set: { createdAt: new Date(0) } }, { timestamps: false, overwriteImmutable: true })
    await runs.tick()
    expect(await t.db.Run.countDocuments({ trigger: 'schedule' })).toBe(0)
  })
})

describe('the live database', () => {
  it('opens a database from before accounts, keeps its owner and lets a second person in', async () => {
    const old = await MongoMemoryServer.create()
    const mongoose = (await import('mongoose')).default
    await mongoose.disconnect()
    const before = await mongoose.createConnection(old.getUri('test')).asPromise()
    await before.collection('users').createIndex({ owner: 1 }, { unique: true, name: 'owner_1', background: true })
    await before.collection('users').insertOne({ email: 'moe@example.com', passwordHash: 'x', owner: true })
    await t.db.connect(old.getUri('test'))
    await t.db.connect(old.getUri('test')) // a restart
    for (const n of [1, 2]) await t.db.User.create({ email: `p${n}@example.com`, passwordHash: 'x' })
    await expect(t.db.User.create({ email: 'p3@example.com', passwordHash: 'x', owner: true })).rejects.toThrow(/duplicate/)
    expect((await t.db.User.findOne({ owner: true })).email).toBe('moe@example.com')
    await before.close()
    await mongoose.disconnect()
    await old.stop()
  })
})
