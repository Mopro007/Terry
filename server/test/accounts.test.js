/** Two people in one Terry: the owner, whose keys are in terry-ai's environment, and Ada, who signed up. */
import { MongoMemoryServer } from 'mongodb-memory-server-core'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { draft, startApp, until } from './helpers.js'

const PASSWORD = 'a long password'
const ADAS_KEY = 'sk-ant-adas-own-secret-key-1234'
let t, runs, ada, owner, guest, adasPaper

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

const VERSION = (await import('../../web/src/terms.js')).VERSION

describe('sign-up', () => {
  it('needs a right code from the email', async () => {
    for (const email of ['ada', { $ne: '' }, 'a@b.c,d@e.f', undefined]) await ada.post('/api/signup/code').send({ email }).expect(400)
    await ada.post('/api/signup/code').send({ email: ' Ada@example.com ' }).expect(204)
    expect(t.ai.mails.at(-1)).toMatchObject({ to: 'ada@example.com', secret: 'mail-secret' })
    await ada.post('/api/signup/code').send({ email: 'ada@example.com' }).expect(429) // one a minute
    const form = { email: 'ada@example.com', password: PASSWORD, timezone: 'Europe/London', owner: true, terms: { version: VERSION } }
    const wrong = t.code() === '000000' ? '000001' : '000000'
    await ada.post('/api/signup').send({ ...form, code: { $ne: '' } }).expect(400)
    await ada.post('/api/signup').send({ ...form, code: wrong }).expect(400)
    await ada.post('/api/signup').send({ ...form, email: 'eve@example.com', code: t.code() }).expect(400)
    await ada.post('/api/signup').send({ ...form, password: 'short', code: t.code() }).expect(400) // the code still works after this
    const { body } = await ada.post('/api/signup').send({ ...form, code: t.code() }).expect(201)
    expect(body).toEqual({ user: { email: 'ada@example.com', owner: false }, step: 'key', ai: { sample: true, checking: false } })
    guest = await t.db.User.findOne({ email: 'ada@example.com' }).lean()
    expect(guest).toMatchObject({ owner: false, terms: null })
    expect((await ada.get('/api/settings')).body.timezone).toBe('Europe/London')
    await request(t.app).post('/api/signup').send({ ...form, code: t.code() }).expect(400) // used
  })
  it('stops guessing after five tries, even with the right code', async () => {
    await request(t.app).post('/api/signup/code').send({ email: 'eve@example.com' }).expect(204)
    const right = t.code()
    const wrong = right === '000000' ? '000001' : '000000'
    const send = (code) => request(t.app).post('/api/signup').send({ email: 'eve@example.com', password: PASSWORD, code })
    await Promise.all(Array.from({ length: 5 }, () => send(wrong).expect(400)))
    await send(right).expect(400)
  })
  it('tells only the inbox that an address has an account', async () => {
    await request(t.app).post('/api/signup/code').send({ email: 'moe@example.com' }).expect(204)
    expect(t.ai.mails.at(-1).subject).toMatch(/already have/)
    await request(t.app).post('/api/signup').send({ email: 'moe@example.com', password: PASSWORD, code: t.code() }).expect(400)
    const before = t.ai.mails.length
    await request(t.app).post('/api/password/code').send({ email: 'nobody@example.com' }).expect(204)
    expect(t.ai.mails.length).toBe(before)
  })
  it('limits codes and new accounts', async () => {
    await t.db.Code.deleteMany({})
    for (let i = 0; i < 10; i++) await request(t.app).post('/api/signup/code').send({ email: `p${i}@example.com` }).expect(204)
    await request(t.app).post('/api/signup/code').send({ email: 'p10@example.com' }).expect(429)
    await t.db.Code.deleteMany({})
    for (const n of [1, 2]) await t.join(request.agent(t.app), `new${n}@example.com`, PASSWORD, { timezone: 'Mars/Base' })
    await request(t.app).post('/api/signup/code').send({ email: 'new3@example.com' }).expect(204)
    await request(t.app).post('/api/signup').send({ email: 'new3@example.com', password: PASSWORD, code: t.code() }).expect(429)
    await t.db.Code.deleteMany({})
    await t.db.Mail.insertMany(Array.from({ length: 50 }, () => ({ kind: 'signup' })))
    expect((await request(t.app).post('/api/signup/code').send({ email: 'p11@example.com' }).expect(429)).body.error).toMatch(/tomorrow/)
    await t.db.Mail.deleteMany({})
    await t.db.User.deleteMany({ email: /^new/ })
  })
  it('lets people try again at once when the email failed', async () => {
    await t.db.Code.deleteMany({})
    t.ai.mailWorks = false
    await request(t.app).post('/api/signup/code').send({ email: 'eve@example.com' }).expect(502)
    t.ai.mailWorks = true
    await request(t.app).post('/api/signup/code').send({ email: 'eve@example.com' }).expect(204)
  })
})

describe('the steps before Terry opens', () => {
  it('keeps everything shut without a key, and terms come after it', async () => {
    for (const url of ['/papers', '/scripts', '/runs', '/trends']) await ada.get(`/api${url}`).expect(403)
    await ada.post('/api/runs').expect(403)
    await ada.put('/api/settings').send({ keywords: ['bees'] }).expect(403)
    await ada.post('/api/terms').send({ version: VERSION }).expect(409)
    expect(await t.db.Run.countDocuments({ userId: guest._id })).toBe(0)
  })
  it('never asks the owner', async () => {
    expect((await t.agent.get('/api/session')).body.step).toBe(null)
    await t.agent.get('/api/papers').expect(200)
  })
})

describe('whose key pays', () => {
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
  it('opens Terry and starts the first run once she agrees to the current terms', async () => {
    expect((await ada.get('/api/session')).body.step).toBe('field')
    await ada.post('/api/terms').send({ version: VERSION }).expect(409)
    await ada.put('/api/field').send({ id: 'ai-neuro' }).expect(200)
    expect((await ada.get('/api/session')).body.step).toBe('voice')
    await ada.put('/api/voice').send({ about: '', sample: '' }).expect(200)
    expect((await ada.get('/api/session')).body.step).toBe('terms')
    await ada.get('/api/papers').expect(403)
    await runs.tick(new Date(Date.now() + 8 * 86_400_000)) // no weekly run before that
    expect(await runningOf(guest)).toBe(null)
    await ada.post('/api/terms').send({ version: '2020-01-01' }).expect(409)
    expect((await ada.post('/api/terms').send({ version: VERSION }).expect(200)).body.step).toBe(null)
    await ada.post('/api/terms').send({ version: VERSION }).expect(200)
    expect(await t.db.Run.countDocuments({ userId: guest._id })).toBe(1)
  })
  it('does that run on her own key', async () => {
    const run = await runningOf(guest)
    expect(run.trigger).toBe('first')
    await decided(run._id)
    const tasks = await work(run._id)
    expect((await t.db.Run.findById(run._id)).sample).toBe(false)
    for (const { keys } of tasks) expect(keys).toEqual({ claude: ADAS_KEY, owner: false })
    adasPaper = (await ada.get('/api/papers')).body.papers[0].id
  })
  it('asks again when the terms change', async () => {
    await t.db.User.updateOne({ _id: guest._id }, { terms: { version: '2020-01-01' } })
    expect((await ada.get('/api/session')).body.step).toBe('terms')
    await ada.get('/api/papers').expect(403)
    await ada.post('/api/terms').send({ version: VERSION }).expect(200)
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
    expect((await ada.get('/api/settings')).body.spent).toBeCloseTo(0.8)
    expect((await t.agent.get('/api/settings')).body.spent).toBeCloseTo(0.5)
  })
  it('stops when she removes her key, instead of using another one', async () => {
    const run = await runs.startRun(guest._id, 'manual')
    await decided(run._id)
    await ada.delete('/api/keys/claude').expect(200)
    expect(await work(run._id)).toEqual([])
    expect(await t.db.Run.findById(run._id).lean()).toMatchObject({ status: 'failed', error: expect.stringMatching(/your own AI key/) })
    t.ai.calls.length = 0
    expect((await ada.get('/api/session')).body.step).toBe('key')
    await ada.post('/api/animations').send({ words: [] }).expect(403)
    await ada.post(`/api/papers/${adasPaper}/scripts`).send({ models: ['claude-opus-5-6'] }).expect(403)
    await ada.post(`/api/papers/${adasPaper}/chat`).send({ question: 'Why?' }).expect(403)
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

describe('the dashboard', () => {
  it('counts what she used, and her credit from the moment she typed it in', async () => {
    const provider = async (name) => (await ada.get('/api/account').expect(200)).body.providers.find((p) => p.provider === name)
    const { body } = await ada.get('/api/account')
    expect(body).toMatchObject({ email: 'ada@example.com', owner: false, ready: true, counts: { runs: 1, papers: 2, scripts: 1 } })
    expect(body.counts.questions).toBeGreaterThan(0)
    expect(body.spent.total).toBeCloseTo(0.8)
    expect(body.jobs.map((j) => j.name)).toContain('Write script')
    expect(await provider('claude')).toMatchObject({ spent: expect.closeTo(0.8), credit: null })
    for (const amount of [-1, 'x', undefined, { $gt: 0 }]) await ada.put('/api/account/credit/claude').send({ amount }).expect(400)
    await ada.put('/api/account/credit/other').send({ amount: 1 }).expect(400)
    await ada.put('/api/account/credit/claude').send({ amount: 5 }).expect(200)
    expect((await provider('claude')).credit).toMatchObject({ amount: 5, left: 5 })
    await t.db.Usage.create([{ userId: guest._id, job: 'Chat', model: 'claude-old-model', cost: 1.5 }, { userId: guest._id, job: 'Chat', model: 'gpt-6-luna', cost: 9 }, { userId: owner._id, job: 'Chat', model: 'claude-opus-5-6', cost: 2 }])
    expect((await provider('claude')).credit.left).toBeCloseTo(3.5)
    expect((await provider('openai')).spent).toBeCloseTo(9)
    await ada.put('/api/account/credit/claude').send({ amount: 1 }).expect(200)
    await t.db.Usage.create({ userId: guest._id, job: 'Chat', model: 'claude-opus-5-6', cost: 3 })
    expect((await provider('claude')).credit.left).toBe(0)
    await ada.put('/api/account/credit/claude').send({ amount: null }).expect(200)
    expect((await provider('claude')).credit).toBe(null)
    await t.db.Usage.deleteMany({ job: 'Chat', inputTokens: null }) // or she reaches her monthly limit
  })
  it('changes the password with an emailed code and signs out the other devices', async () => {
    await t.db.Code.deleteMany({})
    const phone = request.agent(t.app)
    await phone.post('/api/login').send({ email: 'ada@example.com', password: PASSWORD }).expect(200)
    await ada.post('/api/password/code').send({ email: 'ada@example.com' }).expect(204)
    await ada.post('/api/password').send({ email: 'moe@example.com', password: 'another password', code: t.code() }).expect(400)
    await ada.post('/api/password').send({ email: 'ada@example.com', password: 'another password', code: t.code() }).expect(200)
    await ada.get('/api/account').expect(200)
    await phone.get('/api/account').expect(401)
    await phone.post('/api/login').send({ email: 'ada@example.com', password: PASSWORD }).expect(401)
    await phone.post('/api/login').send({ email: 'ada@example.com', password: 'another password' }).expect(200)
  })
  it('sends a code to someone who forgot the password', async () => {
    await t.db.Code.deleteMany({})
    const before = t.ai.mails.length
    await request(t.app).post('/api/password/code').send({ email: 'ada@example.com' }).expect(204)
    await until(() => t.ai.mails.length > before)
    expect(t.ai.mails.at(-1).to).toBe('ada@example.com')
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

describe('deleting an account', () => {
  it('needs the password, removes everything of that person and nothing else', async () => {
    await t.agent.delete('/api/account').send({ password: PASSWORD }).expect(403)
    await ada.delete('/api/account').send({ password: 'wrong' }).expect(403)
    await t.db.Usage.create({ userId: owner._id, job: 'Chat', cost: 1 })
    const papersBefore = await t.db.Paper.countDocuments()
    await ada.delete('/api/account').send({ password: 'another password' }).expect(204)
    await ada.get('/api/account').expect(401)
    for (const model of [t.db.AiKey, t.db.Session, ...Object.values(t.db.PERSONAL)]) expect(await model.countDocuments({ userId: guest._id })).toBe(0)
    expect(await t.db.User.countDocuments({ email: 'ada@example.com' })).toBe(0)
    expect(await t.db.Usage.countDocuments({ userId: owner._id })).toBeGreaterThan(0)
    expect(await t.db.Paper.countDocuments()).toBe(papersBefore)
    await t.agent.get('/api/papers').expect(200)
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
