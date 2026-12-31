import express from 'express'
import mongoose from 'mongoose'
import { config } from './config.js'
import { Report, REPORT_STATUS, User } from './db.js'
import { HttpError } from './errors.js'
import { sendMail } from './mail.js'

const DAY = 86_400_000
const MOST_A_DAY = 10
const PLACES = ['papers', 'scripts', 'teleprompter', 'editor', 'trends', 'account', 'other']

/** Problems that people report on the About page. Everyone can send one, and only the owner reads them. */
export const reports = express.Router()

const optional = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

/** An email that fails must not lose the report: it is already in the list. */
async function tellOwner(report, sender) {
  const owner = await User.findOne({ owner: true }, 'email').lean()
  await sendMail({
    kind: 'report',
    to: owner.email,
    subject: 'New problem report in Terry',
    text: `${report.text}\n\nFrom: ${sender.email}\nPart of Terry: ${report.place}\nDevice: ${report.device || 'not known'}\n\nSee all reports: ${config.webUrl}/reports`,
  })
}

reports.post('/', async (req, res) => {
  const text = optional(req.body.text, 4001)
  if (text.length < 10 || text.length > 4000) throw new HttpError(400, 'Describe the problem in 10 to 4,000 characters.')
  const recent = await Report.countDocuments({ userId: req.user._id, createdAt: { $gt: new Date(Date.now() - DAY) } })
  if (recent >= MOST_A_DAY) throw new HttpError(429, `You sent ${MOST_A_DAY} reports today. Please send the next one tomorrow.`)
  const report = await Report.create({
    userId: req.user._id, text, place: PLACES.includes(req.body.place) ? req.body.place : 'other',
    device: optional(req.body.device, 200), browser: optional(req.headers['user-agent'], 400),
  })
  tellOwner(report, req.user).catch((error) => console.error('No email about a new report:', error.message))
  res.status(201).json({ id: report._id })
})

reports.use((req, _res, next) => next(req.user.owner ? undefined : new HttpError(403, 'Only the owner of this Terry can read the reports.')))

const view = ({ _id, userId, text, place, device, browser, status, createdAt }) => ({
  id: _id, email: userId?.email ?? null, text, place, device, browser, status, createdAt,
})

reports.get('/', async (_req, res) => {
  const list = await Report.find().sort({ createdAt: -1 }).limit(500).populate('userId', 'email').lean()
  res.json(list.map(view))
})

reports.patch('/:id', async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) throw new HttpError(404, 'Not found.')
  if (!REPORT_STATUS.includes(req.body.status)) throw new HttpError(400, 'Choose a status from the list.')
  const report = await Report.findByIdAndUpdate(req.params.id, { status: req.body.status }, { returnDocument: 'after' }).populate('userId', 'email').lean()
  if (!report) throw new HttpError(404, 'This report no longer exists.')
  res.json(view(report))
})
