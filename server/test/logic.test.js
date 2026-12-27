import { describe, expect, it } from 'vitest'
import { lastDue, validRunTime } from '../schedule.js'
import { buzzScores, citationScores, EARLY_WEIGHTS, isRising, LATER_WEIGHTS, total } from '../scoring.js'

describe('score', () => {
  it('matches the examples in the plan', () => {
    expect(total({ appeal: 80, relevance: 90, buzz: 50 }, EARLY_WEIGHTS)).toBe(74)
    expect(total({ appeal: 80, relevance: 90, buzz: 80 }, EARLY_WEIGHTS)).toBe(83)
  })
  it('shares the weight of a missing part', () => {
    expect(total({ appeal: 60, relevance: 60, buzz: 60, citations: null }, LATER_WEIGHTS)).toBe(60)
  })
  it('puts buzz between 50 and 100', () => {
    expect(buzzScores([{ upvotes: 100, stars: 9 }, { upvotes: 5 }, {}])).toEqual([100, 63, 50])
    expect(buzzScores([{}, {}])).toEqual([50, 50])
    expect(buzzScores([])).toEqual([])
  })
  it('compares citations only between papers of a similar age', () => {
    const now = Date.parse('2026-12-27')
    const paper = (publishedAt, citations) => ({ publishedAt, citations })
    expect(citationScores([paper('2026-12-20', 2), paper('2026-12-18', 0), paper('2026-06-01', 500), paper('2026-12-20')], now)).toEqual([100, 50, 100, null])
  })
  it('calls a paper rising only when its buzz really grew', () => {
    expect(isRising(0, 4)).toBe(true)
    expect(isRising(4, 4.2)).toBe(false)
    expect(isRising(0, 1.6)).toBe(false)
  })
})

describe('schedule', () => {
  const sunday8 = { runDay: 0, runTime: '08:00', timezone: 'Asia/Baghdad' }
  it('finds the last due time in Baghdad', () => {
    expect(lastDue(sunday8, new Date('2026-12-27T05:00:00Z')).toISOString()).toBe('2026-12-27T05:00:00.000Z')
    expect(lastDue(sunday8, new Date('2026-12-27T04:59:59Z')).toISOString()).toBe('2026-12-20T05:00:00.000Z')
    expect(lastDue(sunday8, new Date('2026-12-30T12:00:00Z')).toISOString()).toBe('2026-12-27T05:00:00.000Z')
  })
  it('keeps the clock time when summer time starts', () => {
    const berlin = { runDay: 6, runTime: '08:00', timezone: 'Europe/Berlin' }
    expect(lastDue(berlin, new Date('2026-03-30T12:00:00Z')).toISOString()).toBe('2026-03-28T07:00:00.000Z')
  })
  it('accepts only times when the free server is awake', () => {
    expect(['07:00', '23:30', '00:45', '01:00'].every(validRunTime)).toBe(true)
    expect(['01:01', '06:59', '24:00', '8:00', ''].some(validRunTime)).toBe(false)
  })
})
