/** Turns ratings, buzz and citations into one virality score. No AI here, so it can be explained. */

export const EARLY_WEIGHTS = { appeal: 40, relevance: 30, buzz: 30, citations: 0 }
export const LATER_WEIGHTS = { appeal: 35, relevance: 25, buzz: 25, citations: 15 }
export const RUNS_BEFORE_CITATIONS = 4
export const MIN_RELEVANCE = 50
const PARTS = ['appeal', 'relevance', 'buzz', 'citations']

export const defaultWeights = (finishedRuns) => (finishedRuns >= RUNS_BEFORE_CITATIONS ? LATER_WEIGHTS : EARLY_WEIGHTS)

/** A part without data is left out, and the others share its weight. */
export function total(parts, weights) {
  const used = PARTS.filter((p) => weights[p] > 0 && Number.isFinite(parts[p]))
  const sum = used.reduce((n, p) => n + weights[p], 0)
  return sum ? Math.round(used.reduce((n, p) => n + weights[p] * parts[p], 0) / sum) : 0
}

/** Logarithms keep one huge number from hiding everything else. */
export const rawBuzz = (paper) =>
  Math.log1p(paper.upvotes || 0) + Math.log1p(paper.stars || 0) + Math.log1p(paper.hackerNews || 0)

/** 50 means no buzz yet, 100 the most talked-about paper of this run. */
export function buzzScores(papers) {
  const raw = papers.map(rawBuzz)
  const max = Math.max(...raw, 0)
  return raw.map((value) => Math.round(max ? 50 + (50 * value) / max : 50))
}

const WEEK = 7 * 86_400_000
const weeksOld = (paper, now) => Math.max(1, (now - new Date(paper.publishedAt || now)) / WEEK)

/** Citations per week, against papers of a similar age. No number means OpenAlex does not know the paper yet. */
export function citationScores(papers, now = Date.now()) {
  const rate = (p) => p.citations / weeksOld(p, now)
  const known = papers.filter((p) => Number.isFinite(p.citations))
  return papers.map((paper) => {
    if (!Number.isFinite(paper.citations)) return null
    const peers = known.filter((p) => Math.abs(weeksOld(p, now) - weeksOld(paper, now)) <= 4)
    const max = Math.max(...peers.map(rate))
    return Math.round(max ? 50 + (50 * rate(paper)) / max : 50)
  })
}

export const isRising = (before, now) => now - before >= 1.5 && now >= 3
