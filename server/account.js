/** The account dashboard, and deleting an account. */
import { spentThisMonth } from './ai.js'
import { MODEL_PREFIX } from './config.js'
import { AiKey, Chat, Code, Found, PERSONAL, Run, Score, Script, Session, Settings, Usage, User } from './db.js'
import { keyEndings, PROVIDERS } from './keys.js'
import { stepOf } from './onboarding.js'

const real = { sample: { $ne: true } }

/** What a person's AI cost by provider: ever, and since the moment they told Terry their credit. */
async function spending(userId, credits) {
  const sum = (condition) => ({ $sum: condition ? { $cond: [condition, '$cost', 0] } : '$cost' })
  return Promise.all(
    Object.entries(PROVIDERS).map(async ([provider, name]) => {
      const credit = credits?.[provider]
      const [total] = await Usage.aggregate([
        { $match: { userId, model: { $regex: `^${MODEL_PREFIX[provider]}` } } },
        { $group: { _id: null, requests: { $sum: 1 }, spent: sum(), since: sum(credit ? { $gte: ['$createdAt', credit.at] } : false) } },
      ])
      const { requests = 0, spent = 0, since = 0 } = total ?? {}
      return { provider, name, requests, spent, credit: credit ? { ...credit, left: Math.max(0, credit.amount - since) } : null }
    }),
  )
}

export async function accountView(user) {
  const userId = user._id
  const settings = await Settings.findOne({ userId }).lean()
  const [step, month, providers, endings, jobs, runs, papers, scripts, filmed, [chat]] = await Promise.all([
    stepOf(user), spentThisMonth(userId), spending(userId, settings.credits), keyEndings(userId),
    Usage.aggregate([{ $match: { userId } }, { $group: { _id: '$job', requests: { $sum: 1 }, spent: { $sum: '$cost' } } }, { $sort: { spent: -1, requests: -1 } }]),
    Run.countDocuments({ userId, status: 'done', ...real }),
    Score.countDocuments({ userId, ...real }),
    Script.countDocuments({ userId, hook: { $ne: null }, ...real }),
    Script.countDocuments({ userId, status: { $in: ['filmed', 'posted'] }, ...real }),
    Chat.aggregate([
      { $match: { userId, ...real } }, { $unwind: '$messages' }, { $match: { 'messages.role': 'user' } }, { $count: 'questions' },
    ]),
  ])
  return {
    email: user.email, owner: user.owner, since: user.createdAt, terms: user.terms, ready: step === null,
    spent: { month, limit: settings.monthlyLimit, total: providers.reduce((all, p) => all + p.spent, 0) },
    providers: providers.map((p) => ({ ...p, ending: endings[p.provider] ?? null, free: p.provider === 'gemini' && settings.geminiFree })),
    jobs: jobs.map(({ _id, ...job }) => ({ name: _id, ...job })),
    counts: { runs, papers, scripts, filmed, questions: chat?.questions ?? 0 },
  }
}

/** Everything that belongs to one person. The facts about papers are shared, so they stay. */
export async function deleteAccount(userId) {
  // The account goes first: without it, no run or request can start again.
  const user = await User.findByIdAndDelete(userId).lean()
  const runs = await Run.find({ userId }).distinct('_id')
  await Promise.all([
    Found.deleteMany({ run: { $in: runs } }), Code.deleteMany({ email: user?.email }),
    ...[AiKey, Session, ...Object.values(PERSONAL)].map((model) => model.deleteMany({ userId })),
  ])
}
