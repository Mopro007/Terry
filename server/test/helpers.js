import http from 'node:http'
import { MongoMemoryServer } from 'mongodb-memory-server-core'
import request from 'supertest'

/** A stand-in for terry-ai: same endpoints, answers chosen by each test. */
export async function startFakeAi() {
  const ai = { status: { claude: true, gemini: true, openai: false }, calls: [], answers: {} }
  const server = http.createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = raw ? JSON.parse(raw) : undefined
    const reply = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data))
    if (req.url === '/health') return reply(200, { ok: true })
    if (req.headers.authorization !== 'Bearer local-development-only') return reply(401, {})
    if (req.url === '/status') return reply(200, ai.status)
    ai.calls.push({ url: req.url, body })
    if (req.url === '/run') return reply(200, { started: true })
    if (req.url === '/check-key') return body.key.includes('wrong') ? reply(502, { error: 'Claude did not accept this key.' }) : reply(200, { result: { ok: true } })
    if (req.url === '/chat') return res.writeHead(200).end(ai.answers.chat.map((e) => JSON.stringify(e)).join('\n') + '\n')
    try {
      const { result, usage = [] } = await ai.answers[req.url.slice(1)](body)
      reply(200, { result, usage })
    } catch (error) {
      reply(502, { error: error.message })
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  process.env.AI_URL = `http://127.0.0.1:${server.address().port}`
  ai.close = () => server.close()
  return ai
}

/** Must run before the app is imported, because config.js reads the environment once. */
export async function startApp() {
  const ai = await startFakeAi()
  const mongo = await MongoMemoryServer.create()
  const db = await import('../db.js')
  await db.connect(mongo.getUri('test'))
  const { createApp } = await import('../app.js')
  const app = createApp()
  const agent = request.agent(app)
  return {
    ai, app, agent, db,
    internal: (method, url, body) => request(app)[method](`/internal${url}`).set('Authorization', 'Bearer local-development-only').send(body),
    async clear() {
      for (const model of [db.Run, db.Found, db.Paper, db.Score, db.Script, db.Chat, db.Usage, db.Event, db.AiKey, db.Report]) await model.deleteMany({})
      ai.calls.length = 0
      ai.status = { claude: true, gemini: true, openai: false }
    },
    async stop() {
      await db.disconnect()
      await mongo.stop()
      ai.close()
    },
  }
}

export async function until(check) {
  for (let i = 0; i < 200; i++) {
    const value = await check()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error('Waited too long')
}

export const draft = (hook, extra = {}) => ({
  hook, body: 'It uses 20 watts. That is little.', claims: [{ sentence: 'It uses 20 watts.', quote: 'about 20 watts of power', problem: '' }],
  unsourcedNumbers: [], pronunciations: [], captions: {}, words: 10, seconds: 4, fullText: true, ...extra,
})
