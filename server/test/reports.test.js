/** Problem reports: anyone with an account can send one, and only the owner reads them and hears about them. */
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { startApp, until } from './helpers.js'

const sendMail = vi.hoisted(() => vi.fn())
vi.mock('../mail.js', async (original) => ({ ...(await original()), sendMail }))

const PASSWORD = 'a long password'
const PROBLEM = { text: 'The video froze after I pressed Save.', place: 'editor', device: 'iPhone, Safari, installed app, 430 × 932' }
let t, ada, user

beforeAll(async () => {
  t = await startApp()
  await t.agent.post('/api/setup').send({ email: 'moe@example.com', password: PASSWORD }).expect(201)
  const { hashPassword } = await import('../auth.js')
  user = await t.db.User.create({ email: 'ada@example.com', passwordHash: await hashPassword(PASSWORD) })
  ada = request.agent(t.app)
  await ada.post('/api/login').send({ email: 'ada@example.com', password: PASSWORD }).expect(200)
})
afterAll(() => t.stop())
beforeEach(async () => {
  await t.db.Report.deleteMany({})
  sendMail.mockReset().mockResolvedValue()
})

it('reaches the owner’s list and email', async () => {
  await ada.post('/api/reports').set('User-Agent', 'Test browser').send({ ...PROBLEM, status: 'fixed' }).expect(201)
  const { body } = await t.agent.get('/api/reports').expect(200)
  expect(body).toMatchObject([{ ...PROBLEM, email: 'ada@example.com', browser: 'Test browser', status: 'new' }])
  await until(() => sendMail.mock.calls.length)
  const [mail] = sendMail.mock.calls[0]
  expect(mail).toMatchObject({ kind: 'report', to: 'moe@example.com' })
  for (const part of [PROBLEM.text, PROBLEM.device, 'ada@example.com', '/reports']) expect(mail.text).toContain(part)
})

it('keeps the report when the email fails', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  sendMail.mockRejectedValue(new Error('No email settings'))
  await ada.post('/api/reports').send(PROBLEM).expect(201)
  await until(() => log.mock.calls.length)
  expect((await t.agent.get('/api/reports')).body).toHaveLength(1)
  log.mockRestore()
})

it('is private to the owner', async () => {
  const { body } = await ada.post('/api/reports').send(PROBLEM).expect(201)
  await ada.get('/api/reports').expect(403)
  await ada.patch(`/api/reports/${body.id}`).send({ status: 'fixed' }).expect(403)
  await request(t.app).get('/api/reports').expect(401)
  await request(t.app).post('/api/reports').send(PROBLEM).expect(401)
})

it('gets a status from the owner', async () => {
  const { id } = (await ada.post('/api/reports').send(PROBLEM)).body
  expect((await t.agent.patch(`/api/reports/${id}`).send({ status: 'working' }).expect(200)).body).toMatchObject({ id, status: 'working', email: 'ada@example.com' })
  await t.agent.patch(`/api/reports/${id}`).send({ status: 'lost' }).expect(400)
  await t.agent.patch('/api/reports/nonsense').send({ status: 'fixed' }).expect(404)
  await t.agent.patch(`/api/reports/${user._id}`).send({ status: 'fixed' }).expect(404)
})

it('refuses empty, endless and too many reports', async () => {
  for (const text of ['', '   short   ', 'x'.repeat(4001), { $ne: '' }]) await ada.post('/api/reports').send({ text }).expect(400)
  await ada.post('/api/reports').send({ text: PROBLEM.text, place: 'moon', device: 7 }).expect(201)
  expect((await t.agent.get('/api/reports')).body[0]).toMatchObject({ place: 'other', device: '' })
  for (let i = 1; i < 10; i++) await ada.post('/api/reports').send(PROBLEM).expect(201)
  await ada.post('/api/reports').send(PROBLEM).expect(429)
  await t.agent.post('/api/reports').send(PROBLEM).expect(201) // the limit is per person
})

it('is part of the person’s own download', async () => {
  await ada.post('/api/reports').send(PROBLEM).expect(201)
  expect((await ada.get('/api/export')).body.report).toHaveLength(1)
  expect((await t.agent.get('/api/export')).body.report).toHaveLength(0)
})
