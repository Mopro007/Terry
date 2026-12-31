/** The owner's admin page: Moe owns this Terry, and Ada joined it. */
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { VERSION } from '../../web/src/terms.js'
import { startApp, until } from './helpers.js'

const PASSWORD = 'a long password'
const DAY = 86_400_000
let t, runs, ada, owner, guest

beforeAll(async () => {
  t = await startApp()
  runs = await import('../runs.js')
  await t.agent.post('/api/setup').send({ email: 'moe@example.com', password: PASSWORD }).expect(201)
  owner = await t.db.User.findOne({ owner: true }).lean()
  await runs.checkAi()
  ada = request.agent(t.app)
  await t.join(ada, 'ada@example.com', PASSWORD)
  guest = await t.db.User.findOne({ email: 'ada@example.com' }).lean()
  await ada.put('/api/keys/claude').send({ key: 'sk-ant-adas-own-secret-key-1234' }).expect(200)
  await ada.put('/api/field').send({ id: 'ai-neuro' }).expect(200)
  await ada.put('/api/voice').send({ about: '', sample: '' }).expect(200)
  await ada.post('/api/terms').send({ version: VERSION }).expect(200)
  await t.db.Run.deleteMany({})
})
afterAll(() => t.stop())

const adaIn = (body) => body.people.find((p) => p.email === 'ada@example.com')
const suspend = (id, suspended) => t.agent.put(`/api/admin/people/${id}/suspended`).send({ suspended })
const age = (model, filter, days) =>
  model.collection.updateMany(filter, { $set: { createdAt: new Date(Date.now() - days * DAY) } })

describe('who can open it', () => {
  it('is only the owner', async () => {
    await request(t.app).get('/api/admin').expect(401)
    await ada.get('/api/admin').expect(403)
    await request(t.app).put(`/api/admin/people/${owner._id}/suspended`).send({ suspended: true }).expect(401)
    await ada.put(`/api/admin/people/${owner._id}/suspended`).send({ suspended: true }).expect(403)
    expect((await t.db.User.findById(owner._id).lean()).suspendedAt).toBeUndefined()
  })
})

describe('what it shows', () => {
  it('counts people and their use, without examples', async () => {
    const paper = await t.db.Paper.create({ title: 'Secret paper' })
    const example = await t.db.Paper.create({ title: 'Example' })
    const mine = { userId: guest._id }
    const status = 'draft'
    await t.db.Script.create([
      { ...mine, paper: paper._id, status, hook: 'Secret hook', body: 'Secret body' }, { ...mine, paper: example._id, status, hook: 'x', sample: true },
    ])
    await t.db.Chat.create({ ...mine, paper: paper._id, messages: [{ role: 'user', content: 'Secret question' }, { role: 'assistant', content: 'Secret answer' }] })
    await t.db.Run.create([{ ...mine, status: 'done' }, { ...mine, status: 'done', sample: true }, { ...mine, status: 'failed', error: 'Secret error' }])
    await t.db.Usage.create([
      { ...mine, job: 'Write script', model: 'claude-opus-5-6', cost: 0.3 }, { ...mine, job: 'Paper chat', model: 'claude-sonnet-5-6', cost: 0.1 },
      { ...mine, job: 'Old', model: 'claude-opus-5-6', cost: 5 },
    ])
    await age(t.db.Usage, { job: 'Old' }, 40)
    await t.db.Report.create([{ ...mine, text: 'Secret problem' }, { ...mine, text: 'Secret old problem', status: 'fixed' }])

    const { body, text } = await t.agent.get('/api/admin').expect(200)
    expect(body.totals).toEqual({ people: 2, today: 2, week: 2, withKey: 2, suspended: 0 })
    expect(adaIn(body)).toMatchObject({ owner: false, status: 'active', keys: ['Claude'], searches: 1, scripts: 1, questions: 1, requests: 2 })
    expect(adaIn(body).cost).toBeCloseTo(0.4)
    expect(body.people.find((p) => p.owner).keys).toEqual(['Claude', 'Gemini']) // from terry-ai's environment
    expect(body.joined).toEqual([0, 0, 0, 0, 0, 0, 0, 2])
    expect(body.requests).toEqual([0, 0, 1, 0, 0, 0, 0, 2])
    expect(body.work.map((w) => w.name)).toEqual(['Paper chat', 'Write script'])
    expect(body.models.map((m) => m.name).sort()).toEqual(['Claude Opus 5.6', 'Claude Sonnet 5.6'])
    expect(body.runs).toEqual({ all: 2, failed: 1 })
    expect(body.newReports).toBe(1)
    for (const secret of ['ecret', '1234', 'assword']) expect(text).not.toContain(secret)
  })
  it('says who is quiet and who is still setting up', async () => {
    await t.db.User.updateOne({ _id: guest._id }, { lastSeenAt: new Date(Date.now() - 9 * DAY) })
    let { body } = await t.agent.get('/api/admin')
    expect(adaIn(body).status).toBe('quiet')
    expect(body.totals).toMatchObject({ today: 1, week: 1 })
    // An account from before lastSeenAt counts from its last sign-in.
    await t.db.User.updateOne({ _id: guest._id }, { $unset: { lastSeenAt: 1 } })
    body = (await t.agent.get('/api/admin')).body
    expect(adaIn(body).status).toBe('active')
    await ada.get('/api/session').expect(200)
    expect(Date.now() - (await t.db.User.findById(guest._id).lean()).lastSeenAt).toBeLessThan(5000)
    const saved = await t.db.AiKey.find(mineOnly()).lean()
    await t.db.AiKey.deleteMany(mineOnly())
    expect(adaIn((await t.agent.get('/api/admin')).body)).toMatchObject({ status: 'setup', step: 'key' })
    await t.db.AiKey.insertMany(saved)
    await t.db.User.updateOne({ _id: guest._id }, { terms: null })
    expect(adaIn((await t.agent.get('/api/admin')).body)).toMatchObject({ status: 'setup', step: 'terms' })
    await t.db.User.updateOne({ _id: guest._id }, { terms: { version: VERSION, at: new Date() } })
  })
})
const mineOnly = () => ({ userId: guest._id })

describe('suspending', () => {
  it('refuses the owner, unknown accounts and unclear requests', async () => {
    await suspend(owner._id, true).expect(400)
    await suspend('000000000000000000000000', true).expect(404)
    await suspend('nobody', true).expect(404)
    await suspend(guest._id, 'yes').expect(400)
  })
  it('signs the person out and stops their runs and AI', async () => {
    const run = await t.db.Run.create({ userId: guest._id, trigger: 'manual', sample: false })
    const { body } = await suspend(guest._id, true).expect(200)
    expect(adaIn(body).status).toBe('suspended')
    expect(body.totals.suspended).toBe(1)
    await ada.get('/api/papers').expect(401)
    expect((await ada.get('/api/session')).body.user).toBe(null)
    expect((await t.internal('get', `/runs/${run._id}/next`)).body.step).toBe(null)
    expect((await t.db.Run.findById(run._id).lean()).status).toBe('failed')

    const login = (password) => request(t.app).post('/api/login').send({ email: 'ada@example.com', password })
    expect((await login(PASSWORD).expect(403)).body.error).toMatch(/suspended/)
    await login('a wrong password').expect(401) // says nothing about the account

    const mails = t.ai.mails.length
    await request(t.app).post('/api/password/code').send({ email: 'ada@example.com' }).expect(204)
    await until(() => t.ai.mails.length > mails)
    const change = await request(t.app).post('/api/password').send({ email: 'ada@example.com', password: 'another password', code: t.code() }).expect(403)
    expect(change.body.error).toMatch(/suspended/)
    await login('another password').expect(401)

    const ai = await import('../ai.js')
    t.ai.calls.length = 0
    await expect(ai.ask(guest._id, '/script', {})).rejects.toThrow(/suspended/)
    expect(t.ai.calls).toEqual([])

    // A run that slipped through gets no task, so no key either.
    const late = await t.db.Run.create({ userId: guest._id, trigger: 'manual', sample: false })
    expect((await t.internal('get', `/runs/${late._id}/next`)).body).toEqual({ step: null })

    await t.db.Run.deleteMany({})
    await age(t.db.User, {}, 100)
    await runs.tick()
    expect((await t.db.Run.find().lean()).map((r) => String(r.userId))).toEqual([String(owner._id)])
  })
  it('gives everything back', async () => {
    const { body } = await suspend(guest._id, false).expect(200)
    expect(adaIn(body)).toMatchObject({ status: 'active', scripts: 1 })
    await ada.post('/api/login').send({ email: 'ada@example.com', password: PASSWORD }).expect(200)
    expect((await ada.get('/api/scripts').expect(200)).body).toHaveLength(2)
  })
})
