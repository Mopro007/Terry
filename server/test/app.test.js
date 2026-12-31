import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { draft, startApp, until } from './helpers.js'

let t
let runs
const login = { email: 'moe@example.com', password: 'a long password' }

beforeAll(async () => {
  t = await startApp()
  runs = await import('../runs.js')
})
afterAll(() => t.stop())

const paper = (n, extra = {}) => ({
  source: 'arxiv', arxivId: `2612.0000${n}`, title: `Paper ${n}`, authors: ['A'], abstract: 'First sentence. Second one. Third.', url: `https://arxiv.org/abs/2612.0000${n}`,
  publishedAt: '2026-12-20T00:00:00Z', nicheMatch: true, ...extra,
})

/** Plays the part of Python: does each step until the run ends. */
async function work(runId, answers) {
  const steps = []
  for (let i = 0; i < 60; i++) {
    const { body: task } = await t.internal('get', `/runs/${runId}/next`)
    if (!task.step) return steps
    steps.push(task.step)
    let body
    try {
      body = { result: await answers[task.step](task) }
    } catch (error) {
      body = { error: error.message }
    }
    await t.internal('post', `/runs/${runId}/steps/${task.step}`, body).expect(200)
  }
  throw new Error('The run never ended')
}

const answers = (papers, appeal = () => 80) => ({
  fetch: ({ source }) => ({ papers: papers[source] ?? [] }),
  rate: ({ papers: list }) => ({
    ratings: list.map((p) => ({ key: p.key, relevance: p.title.includes('Off') ? 20 : 90, appeal: appeal(p), area: 'core', tags: ['EEG'] })),
    usage: [{ job: 'Rate papers', model: 'claude-haiku-5-5', inputTokens: 10, outputTokens: 5, cost: 0.01 }],
  }),
  signals: ({ papers: list }) => ({ signals: list.map((p) => ({ key: p.key, hackerNews: 0 })), errors: [] }),
  brief: ({ papers: list }) => ({ briefs: list.map((p) => ({ key: p.key, brief: `About ${p.title}` })), usage: [] }),
})

const user = () => t.db.User.findOne()
async function run(script) {
  const started = await runs.startRun((await user())._id, 'manual')
  const steps = await work(started._id, script)
  return { steps, run: await t.db.Run.findById(started._id).lean() }
}

describe('account', () => {
  it('lets the first visitor set up Terry, once', async () => {
    expect((await t.agent.get('/api/session')).body).toEqual({ user: null, needsSetup: true, needsCode: false, signup: true })
    await t.agent.post('/api/setup').send({ ...login, password: 'short' }).expect(400)
    await t.agent.get('/api/papers').expect(401)
    const { headers } = await t.agent.post('/api/setup').send(login).expect(201)
    expect(headers['set-cookie'][0]).toMatch(/HttpOnly/)
    await t.agent.post('/api/setup').send(login).expect(409)
    expect((await t.agent.get('/api/session')).body.user.email).toBe(login.email)
    // The first run starts by itself.
    await until(() => t.ai.calls.some((c) => c.url === '/run'))
  })
  it('signs in, blocks guessing, and hides nothing about the internal endpoints', async () => {
    await request(t.app).post('/api/login').send(login).expect(200)
    for (let i = 0; i < 5; i++) await request(t.app).post('/api/login').send({ ...login, password: 'wrong' }).expect(401)
    await request(t.app).post('/api/login').send(login).expect(429)
    await request(t.app).post('/api/login').send({ email: { $ne: '' }, password: 'x' }).expect(429)
    await request(t.app).get('/internal/library?q=x').expect(401)
  })
  it('refuses requests from other websites', async () => {
    await t.agent.post('/api/runs').set('Origin', 'https://evil.example').expect(403)
  })
})

describe('weekly run', () => {
  beforeEach(() => t.clear())

  it('merges duplicates, drops off-topic papers and ranks the rest', async () => {
    const { steps, run: done } = await run(
      answers(
        {
          arxiv: [paper(1), paper(2), paper(3, { title: 'Off topic' })],
          huggingface: [paper(2, { source: 'huggingface', upvotes: 50, stars: 10 }), paper(9, { nicheMatch: false, upvotes: 900 })],
          biorxiv: [paper(1, { source: 'biorxiv', arxivId: undefined, doi: '10.1/x' })],
        },
      ),
    )
    expect(steps).toEqual(['fetch', 'fetch', 'fetch', 'rate', 'signals', 'brief'])
    expect(done.status).toBe('done')
    expect(await t.db.Paper.countDocuments()).toBe(3)
    const { body } = await t.agent.get('/api/papers').expect(200)
    expect(body.papers.map((p) => [p.title, p.total, p.brief])).toEqual([['Paper 2', 89, 'About Paper 2'], ['Paper 1', 74, 'About Paper 1']])
    expect(await t.db.Found.countDocuments()).toBe(0)
    expect((await t.agent.get('/api/settings')).body.spent).toBeCloseTo(0.01)
  })

  it('does not list a paper twice, and brings it back only when it takes off', async () => {
    await run(answers({ arxiv: [paper(1)] }))
    const quiet = await run(answers({ arxiv: [paper(1)] }))
    expect(quiet.run.picked).toEqual([])
    const loud = answers({ arxiv: [paper(1), paper(2)] })
    loud.signals = ({ papers: list }) => ({ signals: list.map((p) => ({ key: p.key, hackerNews: p.title === 'Paper 1' ? 300 : 0 })) })
    await run(loud)
    const { body } = await t.agent.get('/api/papers')
    expect(body.papers.map((p) => [p.title, p.rising])).toEqual([['Paper 1', true], ['Paper 2', false]])
  })

  it('goes on without a source that fails, and says so', async () => {
    const script = answers({ arxiv: [paper(1)] })
    const { fetch } = script
    script.fetch = (task) => {
      if (task.source === 'biorxiv') throw new Error('status 500')
      return fetch(task)
    }
    const { run: done } = await run(script)
    expect(done.status).toBe('done')
    expect(done.notes).toEqual(['bioRxiv: status 500'])
    expect(done.picked).toHaveLength(1)
  })

  it('stops with a clear reason when the AI refuses every rating', async () => {
    const script = answers({ arxiv: [paper(1)] })
    script.rate = () => {
      throw new Error('Claude rejected the API key.')
    }
    const { run: done } = await run(script)
    expect([done.status, done.error]).toEqual(['failed', 'Claude rejected the API key.'])
  })

  it('shows the start of the abstract when a brief fails', async () => {
    const script = answers({ arxiv: [paper(1)] })
    script.brief = () => {
      throw new Error('no')
    }
    await run(script)
    expect((await t.agent.get('/api/papers')).body.papers[0].brief).toBe('First sentence. Second one.')
  })

  it('allows one run at a time, wakes a silent one and gives up in the end', async () => {
    const started = await runs.startRun((await user())._id, 'manual')
    await t.agent.post('/api/runs').expect(409)
    await until(() => t.ai.calls.length === 1)
    for (let i = 0; i < 6; i++) {
      await t.db.Run.updateOne({ _id: started._id }, { lastSeenAt: new Date(0) })
      await runs.tick(new Date(0 + 10 * 60_000))
      await t.db.Run.updateOne({ _id: started._id }, { lastSeenAt: new Date(0) })
    }
    expect(t.ai.calls.length).toBe(5)
    expect((await t.db.Run.findById(started._id)).status).toBe('failed')
  })

  it('starts on schedule once', async () => {
    await t.db.User.updateOne({}, { $set: { createdAt: new Date(0) } }, { timestamps: false, overwriteImmutable: true })
    await runs.tick()
    await runs.tick()
    expect(await t.db.Run.find().distinct('trigger')).toEqual(['schedule'])
    expect(await t.db.Run.countDocuments()).toBe(1)
  })

  it('stops at the monthly limit', async () => {
    await t.agent.put('/api/settings').send({ monthlyLimit: 0 }).expect(200)
    await t.agent.post('/api/runs').expect(402)
    const { run: done } = await run(answers({ arxiv: [paper(1)] }))
    expect(done.error).toMatch(/monthly AI limit/)
    await t.agent.put('/api/settings').send({ monthlyLimit: 10 }).expect(200)
  })

  it('shows samples until a key arrives, then removes them and nothing else', async () => {
    t.ai.status = { claude: false, gemini: false }
    await runs.checkAi()
    const first = await runs.startRun((await user())._id, 'first')
    await until(async () => (await t.db.Run.findById(first._id)).sample === true)
    await work(first._id, answers({ arxiv: [paper(1)] }))
    expect(await runs.checkAi()).toBe(false)
    await t.agent.post('/api/runs').expect(400)
    t.ai.status = { claude: true, gemini: false }
    expect(await runs.checkAi()).toBe(true)
    expect(await t.db.Score.countDocuments()).toBe(0)
    expect(await t.db.Run.countDocuments({ trigger: 'first', status: 'running' })).toBe(1)
    expect(await runs.checkAi()).toBe(false)
  })
})

describe('scripts', () => {
  let id
  const state = async () => (await t.agent.get(`/api/papers/${id}`)).body
  const idle = () => until(async () => (await state()).script?.job === null && (await state()).script)

  beforeEach(async () => {
    await t.clear()
    await run(answers({ arxiv: [paper(1)] }))
    id = (await t.agent.get('/api/papers')).body.papers[0].id
    t.ai.answers = {
      script: ({ model }) => ({ result: draft(`Hook from ${model}`), usage: [{ job: 'Write script', model, inputTokens: 1, outputTokens: 1, cost: 0.3 }] }),
      rewrite: () => ({ result: draft('New hook') }),
      review: () => ({ result: { verdict: 'Fine', issues: [] } }),
    }
  })

  it('writes, reviews, edits, approves and records views', async () => {
    await t.agent.post(`/api/papers/${id}/scripts`).send({ models: ['claude-opus-5-6'] }).expect(202)
    const script = await idle()
    expect(script).toMatchObject({ status: 'draft', hook: 'Hook from claude-opus-5-6', model: 'Claude Opus 5.6', review: { verdict: 'Fine' } })
    const edited = await t.agent.patch(`/api/scripts/${script.id}`).send({ hook: 'Mine', body: 'It uses 30 watts.' }).expect(200)
    expect(edited.body.claims[0].edited).toBe(true)
    expect(edited.body.versions).toHaveLength(1)
    await t.agent.patch(`/api/scripts/${script.id}`).send({ hook: 'Mine again', body: 'It uses 20 watts.' }).expect(200)
    const posted = await t.agent.patch(`/api/scripts/${script.id}`).send({ status: 'posted', views: 120 }).expect(200)
    expect(posted.body).toMatchObject({ status: 'posted', views: 120 })
    expect(posted.body.claims[0].edited).toBe(false)
    expect(posted.body.versions).toHaveLength(1)
    await t.agent.patch(`/api/scripts/${script.id}`).send({ hook: '', body: ' ' }).expect(400)
    expect((await t.agent.get('/api/trends')).body.videos).toEqual([{ title: 'Paper 1', views: 120, total: 74 }])
  })

  it('hides the models of a comparison until one is picked', async () => {
    await t.agent.post(`/api/papers/${id}/scripts`).send({ models: ['claude-opus-5-6', 'gemini-4-hydrogen'] }).expect(202)
    const script = await idle()
    expect(script.status).toBe('pick')
    expect(JSON.stringify({ ...script, drafts: script.drafts.map((d) => ({ ...d, hook: '' })) })).not.toMatch(/opus|hydrogen/i)
    await t.agent.post(`/api/scripts/${script.id}/pick`).send({ draft: 1 }).expect(200)
    const picked = await idle()
    expect(picked.hook).toBe(script.drafts[1].hook)
    expect(t.ai.calls.filter((c) => c.url === '/review')).toHaveLength(1)
    const { wins, spent } = (await t.agent.get('/api/settings')).body
    expect(wins.map((w) => w.of)).toEqual([1, 1])
    expect(spent).toBeCloseTo(0.31) // the free Gemini tier costs nothing
  })

  it('keeps the old text when a rewrite fails, and allows only one job at a time', async () => {
    await t.agent.post(`/api/papers/${id}/scripts`).send({ models: ['claude-opus-5-6'] })
    const script = await idle()
    let release
    t.ai.answers.rewrite = () => new Promise((_, reject) => (release = () => reject(new Error('Model is busy'))))
    await t.agent.post(`/api/scripts/${script.id}/rewrite`).send({ instruction: 'Shorter' }).expect(202)
    await t.agent.post(`/api/scripts/${script.id}/rewrite`).send({ instruction: 'Shorter' }).expect(409)
    await until(() => release)
    release()
    const after = await until(async () => (await state()).script.job?.error && (await state()).script)
    expect(after).toMatchObject({ hook: script.hook, job: { error: 'Model is busy' } })
    t.ai.answers.rewrite = () => ({ result: draft('New hook') })
    await t.agent.post(`/api/scripts/${script.id}/rewrite`).send({ instruction: 'Shorter' }).expect(202)
    expect((await idle()).hook).toBe('New hook')
  })

  it('uses approved scripts as examples for the next one', async () => {
    await run(answers({ arxiv: [paper(2)] }))
    await t.agent.post(`/api/papers/${id}/scripts`).send({ models: ['claude-opus-5-6'] })
    const script = await idle()
    await t.agent.patch(`/api/scripts/${script.id}`).send({ status: 'approved' })
    id = (await t.agent.get('/api/papers')).body.papers[0].id
    await t.agent.post(`/api/papers/${id}/scripts`).send({ models: ['claude-opus-5-6'] })
    await idle()
    expect(t.ai.calls.filter((c) => c.url === '/script').map((c) => c.body.examples.length)).toEqual([0, 1])
  })

  it('writes and rewrites in the chosen style, and remembers it', async () => {
    const sent = (url) => t.ai.calls.filter((c) => c.url === url).map((c) => c.body.structure)
    const write = (style) => t.agent.post(`/api/papers/${id}/scripts`).send({ models: ['claude-opus-5-6'], style })
    await write({ id: 'nope' }).expect(400)
    await write({ id: 'own', structure: ' ' }).expect(400)
    await write({ id: 'own', structure: 'x'.repeat(2001) }).expect(400)
    expect((await state()).script).toBe(null)

    await write({ id: 'own', structure: 'Begin with a joke' }).expect(202)
    const script = await idle()
    expect(script.style).toBe('Your own structure')
    await t.agent.post(`/api/scripts/${script.id}/rewrite`).send({ instruction: 'Shorter' }).expect(202)
    expect((await idle()).style).toBe('Your own structure')
    expect(sent('/rewrite')).toEqual(['Begin with a joke'])

    await write({ id: 'myth' }).expect(202)
    expect((await idle()).style).toBe('Myth and fact')
    await write(undefined).expect(202) // an app that is still open from before this change
    expect((await idle()).style).toBe('The honest take')
    expect(sent('/script')).toEqual(['Begin with a joke', expect.stringContaining('assumption that the paper itself questions'), ''])
    const { scriptStyle, ownStructure, styles } = (await t.agent.get('/api/settings')).body
    expect({ scriptStyle, ownStructure, count: styles.length }).toEqual({ scriptStyle: 'honest', ownStructure: 'Begin with a joke', count: 6 })
  })

  it('offers the home style to an account from before styles existed', async () => {
    await t.db.Settings.collection.updateMany({}, { $unset: { scriptStyle: '', ownStructure: '' } })
    expect((await t.agent.get('/api/settings')).body).toMatchObject({ scriptStyle: 'honest', ownStructure: '' })
    await t.agent.post(`/api/papers/${id}/scripts`).send({ models: ['claude-opus-5-6'], style: { id: 'story' } }).expect(202)
    await idle()
    expect((await t.agent.get('/api/settings')).body).toMatchObject({ scriptStyle: 'story', ownStructure: '' })
  })

  it('refuses a model without a key', async () => {
    t.ai.status = { claude: true, gemini: false }
    await (await import('../ai.js')).readStatus()
    const { body } = await t.agent.post(`/api/papers/${id}/scripts`).send({ models: ['gemini-4-hydrogen'] }).expect(400)
    expect(body.error).toMatch(/needs your own Gemini API key/)
  })

  it('plans animations from the spoken words and the paper of the script', async () => {
    await t.agent.post(`/api/papers/${id}/scripts`).send({ models: ['claude-opus-5-6'] }).expect(202)
    const script = await idle()
    const words = ['Your', 'brain', 'uses', 'twenty', 'watts.'].map((text, i) => ({ text, start: i, end: i + 0.8 }))
    let answer
    t.ai.answers.animations = () => new Promise((resolve) => (answer = resolve))
    const { body } = await t.agent.post('/api/animations').send({ words, script: script.id }).expect(202)
    await t.agent.post('/api/animations').send({ words }).expect(409)
    await until(() => answer)
    expect((await t.agent.get(`/api/animations/${body.id}`)).body).toEqual({ state: 'working' })
    answer({ result: { scenes: [{ kind: 'number' }] }, usage: [{ job: 'Plan animations', model: 'claude-sonnet-5-6', cost: 0.05 }] })
    const done = await until(async () => {
      const { body: plan } = await t.agent.get(`/api/animations/${body.id}`)
      return plan.state === 'done' && plan
    })
    expect(done).toMatchObject({ scenes: [{ kind: 'number' }], paper: 'Paper 1' })
    expect(t.ai.calls.at(-1).body).toMatchObject({ paper: { title: 'Paper 1' }, words, model: 'claude-sonnet-5-6' })
    expect(await t.db.Usage.countDocuments({ job: 'Plan animations' })).toBe(1)

    t.ai.answers.animations = () => { throw new Error('No key') }
    const { body: second } = await t.agent.post('/api/animations').send({ words }).expect(202)
    const failed = await until(async () => {
      const { body: plan } = await t.agent.get(`/api/animations/${second.id}`)
      return plan.state === 'failed' && plan
    })
    expect(failed.error).toBe('No key')
    await t.agent.post('/api/animations').send({ words: [{ text: 'x' }] }).expect(400)
    await t.agent.get('/api/animations/unknown').expect(404)
  })

  it('gives the video the first page of the paper', async () => {
    await t.agent.post(`/api/papers/${id}/scripts`).send({ models: ['claude-opus-5-6'] }).expect(202)
    const script = await idle()
    const page = () => t.agent.get(`/api/scripts/${script.id}/page`).expect(200)
    t.ai.answers.picture = () => { throw new Error('No PDF') }
    expect((await page()).body).toMatchObject({ title: 'Paper 1', picture: null })
    t.ai.answers.picture = () => ({ result: { image: 'data:', title: [[0, 0, 1, 1]] } })
    expect((await page()).body.picture.title).toHaveLength(1)
    const before = t.ai.calls.filter((c) => c.url === '/picture')
    await page()
    expect(t.ai.calls.filter((c) => c.url === '/picture')).toHaveLength(before.length)
    // It costs nothing, so no key leaves the server for it.
    expect(before.at(-1).body.keys).toBeUndefined()
    await t.agent.get(`/api/scripts/${id}/page`).expect(404)
  })

  it('chats, and changes the script only after a yes', async () => {
    await t.agent.post(`/api/papers/${id}/scripts`).send({ models: ['claude-opus-5-6'] })
    await idle()
    t.ai.answers.chat = [
      { type: 'text', text: 'Try ' }, { type: 'text', text: 'this.' },
      { type: 'proposal', hook: 'Better hook', body: 'It uses 20 watts.', reason: 'Stronger' },
      { type: 'usage', job: 'Paper chat', model: 'claude-sonnet-5-6', inputTokens: 1, outputTokens: 1, cost: 0.02 },
    ]
    const answer = await t.agent.post(`/api/papers/${id}/chat`).send({ question: 'Better opening?' }).buffer().parse((res, done) => {
      let all = ''
      res.on('data', (c) => (all += c)).on('end', () => done(null, all))
    })
    expect(answer.body).toMatch(/"saved"/)
    expect(answer.body).not.toMatch(/usage/)
    const { chat, script } = await state()
    expect(chat.map((m) => m.content)).toEqual(['Better opening?', 'Try this.'])
    expect(script.hook).not.toBe('Better hook')
    const url = `/api/papers/${id}/chat/${chat[1]._id}/decision`
    expect((await t.agent.post(url).send({ accept: true }).expect(200)).body.script).toMatchObject({ hook: 'Better hook', status: 'draft' })
    await t.agent.post(url).send({ accept: true }).expect(409)

    t.ai.answers.chat = [{ type: 'error', message: 'Too long' }]
    await t.agent.post(`/api/papers/${id}/chat`).send({ question: 'Again?' })
    expect((await state()).chat).toHaveLength(2)
    await t.agent.delete(`/api/papers/${id}/chat`).expect(204)
  })
})

describe('the rest', () => {
  it('rates and dismisses papers', async () => {
    await t.clear()
    await run(answers({ arxiv: [paper(1), paper(2)] }))
    const [first] = (await t.agent.get('/api/papers')).body.papers
    await t.agent.patch(`/api/papers/${first.id}`).send({ rating: 4 }).expect(200)
    await t.agent.patch(`/api/papers/${first.id}`).send({ rating: 9 }).expect(400)
    await t.agent.patch(`/api/papers/${first.id}`).send({ dismissed: true }).expect(200)
    expect((await t.agent.get('/api/papers')).body.papers).toHaveLength(1)
    await t.agent.get('/api/papers/nonsense').expect(404)
    const mine = `/library?user=${(await user())._id}`
    const { body } = await t.internal('get', `${mine}&q=paper`)
    expect(body).toHaveLength(2)
    expect((await t.internal('get', `${mine}&id=${body[0].id}`)).body.abstract).toMatch(/First/)
    expect((await t.internal('get', `${mine}&id=made-up`)).body.error).toBeTruthy()
    await t.internal('get', '/library?q=paper').expect(400)
  })
  it('checks settings', async () => {
    await t.agent.put('/api/settings').send({ runTime: '03:00' }).expect(400)
    await t.agent.put('/api/settings').send({ weights: { appeal: 0, relevance: 0, buzz: 0, citations: 0 } }).expect(400)
    const { body } = await t.agent.put('/api/settings').send({ runDay: 3, weights: { appeal: 10, relevance: 0, buzz: 0, citations: 0 }, userId: 'x' }).expect(200)
    expect([body.runDay, body.customWeights]).toEqual([3, true])
  })
  it('exports the data without secrets', async () => {
    const { text } = await t.agent.get('/api/export').expect(200)
    expect(JSON.parse(text).score).toHaveLength(2)
    expect(text).not.toMatch(/passwordHash|tokenHash/)
  })
  it('signs out', async () => {
    await t.agent.post('/api/logout').expect(204)
    await t.agent.get('/api/papers').expect(401)
  })
})
