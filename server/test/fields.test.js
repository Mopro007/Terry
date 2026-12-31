/** Everybody has a field and a voice of their own. */
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { draft, startApp, until } from './helpers.js'

const PASSWORD = 'a long password'
let t, f, runs, ada, owner, guest

beforeAll(async () => {
  t = await startApp()
  f = await import('../fields.js')
  runs = await import('../runs.js')
  await t.agent.post('/api/setup').send({ email: 'moe@example.com', password: PASSWORD }).expect(201)
  owner = await t.db.User.findOne({ email: 'moe@example.com' }).lean()
  await runs.checkAi()
  ada = request.agent(t.app)
  await t.join(ada, 'ada@example.com', PASSWORD)
  guest = await t.db.User.findOne({ email: 'ada@example.com' }).lean()
  await t.db.User.updateOne({ _id: guest._id }, { terms: { version: (await import('../../web/src/terms.js')).VERSION } })
})
afterAll(() => t.stop())

const found = [1, 2].map((n) => ({
  source: 'arxiv', arxivId: `2612.1000${n}`, title: `Paper ${n}`, authors: ['A'], abstract: 'One. Two.', url: 'https://arxiv.org', publishedAt: '2026-12-20T00:00:00Z', nicheMatch: true,
}))
const decided = (id) => until(async () => (await t.db.Run.findById(id).lean()).sample !== undefined)
/** Starts a run, plays Python for it and returns every task. Papers get this part of the field. */
async function look(user, area, tag) {
  const { _id } = (await t.db.Run.findOne({ userId: user._id, status: 'running' }).lean()) ?? (await runs.startRun(user._id, 'manual'))
  await decided(_id)
  const tasks = []
  for (;;) {
    const { body: task } = await t.internal('get', `/runs/${_id}/next`)
    if (!task.step) return tasks
    tasks.push(task)
    const list = task.papers ?? []
    const result = {
      fetch: () => ({ papers: task.source === 'arxiv' ? found : [] }),
      rate: () => ({ ratings: list.map((p) => ({ key: p.key, relevance: 90, appeal: 80, area, tags: [tag] })) }),
      signals: () => ({ signals: [] }), brief: () => ({ briefs: list.map((p) => ({ key: p.key, brief: 'B' })) }),
    }[task.step]()
    await t.internal('post', `/runs/${_id}/steps/${task.step}`, { result }).expect(200)
  }
}
const step = (tasks, name) => tasks.filter((x) => x.step === name)
const PLAN = {
  name: 'Deep sea', scope: 'life in the deep sea', thin: true, keywords: ['coral'], arxiv: { all: [], matching: ['q-bio.PE'] }, biorxiv: ['ecology'], medrxiv: [],
  areas: [{ id: '1-fish', name: 'Glowing fish', about: 'fish that glow' }], topics: ['coral'],
}

describe('the ready fields', () => {
  it('are complete', () => {
    expect(new Set(f.FIELDS.map((x) => x.id)).size).toBe(f.FIELDS.length)
    for (const field of f.FIELDS) {
      expect(field.areas).toHaveLength(3)
      for (const { id } of field.areas) expect(field.rubric).toContain(`Area: ${id}`)
      expect(field.rubric).not.toContain('undefined')
      expect(field.topics.length).toBeGreaterThan(20)
      // The limits of the settings form.
      expect(field.keywords.length).toBeLessThanOrEqual(40)
      expect(field.rubric.length).toBeLessThan(4000)
      expect(field.arxiv.all.length + field.arxiv.matching.length).toBeGreaterThan(0)
    }
  })
})

describe('someone who never chose', () => {
  it('keeps the first field, its parts and the built-in voice as the owner', async () => {
    const tasks = await look(owner, 'bci', 'EEG')
    expect(step(tasks, 'fetch').map((x) => x.source)).toEqual(['arxiv', 'huggingface', 'biorxiv'])
    expect(step(tasks, 'fetch')[2].search.keywords).toContain('deep learning')
    expect(step(tasks, 'rate')[0].settings).toMatchObject({ scope: 'AI and neuroscience', areas: ['core', 'bci', 'brain_data'] })
    // Ratings and settings from before this feature have neither a field nor a part.
    await t.db.Score.updateMany({ userId: owner._id }, { $unset: { field: 1, part: 1 } })
    await t.db.Settings.collection.updateOne({ userId: owner._id }, { $unset: { field: 1, voice: 1 } })
    const { papers } = (await t.agent.get('/api/papers')).body
    expect(papers.map((p) => p.part)).toEqual(Array(2).fill({ name: 'Brain-computer interfaces', shape: 1 }))
    expect((await t.agent.get('/api/trends')).body.topics[0]).toMatchObject({ name: 'EEG', total: 2 })
    expect((await t.agent.get('/api/settings')).body).toMatchObject({ voice: null, field: { id: 'ai-neuro' } })
    expect(step(await look(owner, 'bci', 'EEG'), 'rate')).toEqual([]) // nothing is rated twice
    expect((await t.agent.get('/api/session')).body.step).toBe(null)
  })
})

describe('choosing a field', () => {
  it('is a step at sign-up, and the search, ratings and briefs follow it', async () => {
    await ada.put('/api/field').send({ id: 'space' }).expect(200)
    await ada.put('/api/keys/claude').send({ key: 'sk-ant-adas-own-secret-key-1234' }).expect(200)
    expect((await ada.get('/api/session')).body.step).toBe('voice')
    await ada.put('/api/voice').send({}).expect(200)
    expect((await ada.get('/api/session')).body.step).toBe(null)
    const tasks = await look(guest, 'stars', 'black holes')
    expect(step(tasks, 'fetch').map((x) => x.source)).toEqual(['arxiv', 'huggingface'])
    expect(step(tasks, 'fetch')[0].search).toMatchObject({ all: ['astro-ph.EP'], keywords: expect.arrayContaining(['exoplanet']) })
    expect(step(tasks, 'rate')[0].settings).toMatchObject({ scope: 'space and astronomy', areas: ['planets', 'stars', 'universe'] })
    expect(step(tasks, 'brief')[0].settings.scope).toBe('space and astronomy')
    expect((await ada.get('/api/papers')).body.papers[0].part).toEqual({ name: 'Stars and black holes', shape: 1 })
  })
  it('refuses unknown fields and empty descriptions', async () => {
    for (const body of [{}, { id: 'magic' }, { id: 'own' }, { id: 'own', description: ' ' }, { id: 'own', description: 'x'.repeat(601) }]) {
      await ada.put('/api/field').send(body).expect(400)
    }
  })
  it('sets up an own field with her key, and pays for it once', async () => {
    t.ai.calls.length = 0
    t.ai.answers.field = () => ({ result: PLAN, usage: [{ job: 'Set up field', model: 'claude-haiku-5-5', cost: 0.004 }] })
    const mine = { id: 'own', description: 'Glowing fish' }
    const { body } = await ada.put('/api/field').send(mine).expect(200)
    expect(body.field).toMatchObject({ id: 'own', name: 'Deep sea', description: 'Glowing fish', thin: true, areas: ['Glowing fish'] })
    expect(body.keywords).toEqual(['coral'])
    expect(body.rubric).toContain('fish that glow')
    await ada.put('/api/settings').send({ keywords: ['squid'] }).expect(200)
    expect((await ada.put('/api/field').send(mine).expect(200)).body.keywords).toEqual(['squid'])
    const calls = t.ai.calls.filter((c) => c.url === '/field')
    expect(calls).toHaveLength(1)
    expect(calls[0].body).toMatchObject({ description: 'Glowing fish', keys: { claude: 'sk-ant-adas-own-secret-key-1234', owner: false } })
    expect((await ada.get('/api/settings')).body.spent).toBeCloseTo(0.004)
  })
  it('keeps the old field when the AI fails', async () => {
    t.ai.answers.field = () => {
      throw new Error('Terry could not find a research field in that.')
    }
    expect((await ada.put('/api/field').send({ id: 'own', description: 'asdf' }).expect(502)).body.error).toMatch(/could not find/)
    expect((await ada.get('/api/settings')).body.field.name).toBe('Deep sea')
  })
  it('rates known papers again for the new field, but not the ones she removed', async () => {
    const { papers } = (await ada.get('/api/papers')).body
    await ada.patch(`/api/papers/${papers[0].id}`).send({ dismissed: true }).expect(200)
    expect((await ada.get('/api/trends')).body.topics).toEqual([]) // the old field's topics are not mixed in
    const tasks = await look(guest, '1-fish', 'coral')
    expect(step(tasks, 'rate')[0].papers.map((p) => p.key)).toEqual([papers[1].id])
    const now = (await ada.get('/api/papers')).body.papers
    expect(now.map((p) => [p.id, p.part.name])).toEqual([[papers[1].id, 'Glowing fish']])
    // The owner has the same papers, and nothing changed there.
    expect((await t.agent.get('/api/papers')).body.papers).toHaveLength(0) // the last run found nothing new
    expect(await t.db.Score.countDocuments({ userId: owner._id, area: 'bci' })).toBe(2)
  })
  it('starts a run that is going again, for the new field', async () => {
    const old = await runs.startRun(guest._id, 'manual')
    await decided(old._id)
    expect((await t.internal('get', `/runs/${old._id}/next`)).body.search.keywords).toEqual(['squid'])
    await ada.put('/api/field').send({ id: 'climate' }).expect(200)
    expect((await t.internal('get', `/runs/${old._id}/next`)).body.step).toBe(null)
    // A late answer for the old field is dropped.
    await t.internal('post', `/runs/${old._id}/steps/fetch`, { result: { papers: found } }).expect(200)
    expect(await t.db.Found.countDocuments()).toBe(0)
    expect(step(await look(guest, 'nature', 'birds'), 'fetch')[0].search.keywords).toContain('coral')
  })
})

describe('the voice', () => {
  const write = async (person) => {
    t.ai.calls.length = 0
    t.ai.answers.script = () => ({ result: draft('Hook') })
    t.ai.answers.review = () => ({ result: { verdict: 'Fine', issues: [] } })
    const { paper } = await t.db.Score.findOne({ userId: person === ada ? guest._id : owner._id }).lean()
    await person.post(`/api/papers/${paper}/scripts`).send({ models: ['claude-opus-5-6'] }).expect(202)
    await until(async () => (await person.get(`/api/papers/${paper}`)).body.script?.job === null)
    return t.ai.calls.find((c) => c.url === '/script').body.speaker
  }
  it('is hers in her scripts, and never the owner’s', async () => {
    expect(await write(ada)).toEqual({ home: false, about: '', sample: '', field: 'climate and the environment' })
    await ada.put('/api/voice').send({ about: ' I whisper ', sample: 'Hello there' }).expect(200)
    expect(await write(ada)).toMatchObject({ home: false, about: 'I whisper', sample: 'Hello there' })
    for (const body of [{ about: 'x'.repeat(1501) }, { sample: 'x'.repeat(5001) }, { about: { $ne: '' } }]) await ada.put('/api/voice').send(body).expect(400)
  })
  it('is built in for the owner, until they write another one', async () => {
    expect(await write(t.agent)).toEqual({ home: true, about: '', sample: '', field: 'AI and neuroscience' })
    await t.agent.put('/api/voice').send({ about: 'Short', sample: '' }).expect(200)
    expect(await write(t.agent)).toMatchObject({ home: false, about: 'Short' })
    await t.agent.put('/api/voice').send({ about: '', sample: '' }).expect(200)
    expect((await write(t.agent)).home).toBe(true)
  })
})
