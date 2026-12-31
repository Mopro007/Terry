/** Endpoints for terry-ai only, protected by the shared secret. */
import express from 'express'
import mongoose from 'mongoose'
import { requireSecret } from './auth.js'
import { Score } from './db.js'
import { HttpError } from './errors.js'
import { nextStep, saveStep } from './runs.js'

export const internal = express.Router()
internal.use(requireSecret)

const isId = (id) => mongoose.isObjectIdOrHexString(id)

internal.get('/runs/:id/next', async (req, res) => {
  if (!isId(req.params.id)) throw new HttpError(404, 'Unknown run')
  res.json((await nextStep(req.params.id)) ?? { step: null })
})

internal.post('/runs/:id/steps/:step', async (req, res) => {
  if (!isId(req.params.id)) throw new HttpError(404, 'Unknown run')
  await saveStep(req.params.id, req.params.step, req.body)
  res.json({ ok: true })
})

/** The chat's view of the saved papers. */
internal.get('/library', async (req, res) => {
  if (!isId(req.query.user)) throw new HttpError(400, 'Say whose papers to search.')
  const userId = req.query.user
  const view = (s) => ({ id: s.paper._id, title: s.paper.title, brief: s.brief, tags: s.tags, relevance: s.relevance, appeal: s.appeal })
  if (req.query.id) {
    const score = isId(req.query.id) && (await Score.findOne({ userId, paper: req.query.id }).populate('paper').lean())
    if (!score) return res.json({ error: 'No saved paper has this id.' })
    return res.json({ ...view(score), abstract: score.paper.abstract, url: score.paper.url, authors: score.paper.authors })
  }
  const words = String(req.query.q || '').toLowerCase().split(/\W+/).filter((w) => w.length > 2).slice(0, 8)
  const all = await Score.find({ userId, relevance: { $gte: 50 } }).sort({ createdAt: -1 }).limit(2000).populate('paper', 'title abstract').lean()
  const matches = all
    .map((s) => {
      const [title, rest] = [s.paper.title.toLowerCase(), `${s.paper.abstract} ${s.tags.join(' ')}`.toLowerCase()]
      return { s, points: words.reduce((n, w) => n + (title.includes(w) ? 3 : 0) + (rest.includes(w) ? 1 : 0), 0) }
    })
    .filter((m) => m.points)
    .sort((a, b) => b.points - a.points)
    .slice(0, 8)
  res.json(matches.map((m) => view(m.s)))
})
