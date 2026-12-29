import { afterEach, describe, expect, it, vi } from 'vitest'
import { record } from '../src/recorder.js'

/** Safari on iOS 27, WebKit bug 315091: an MP4 recorded without a timeslice loses its picture after about 13 seconds. */
class SafariRecorder {
  static isTypeSupported = (type) => type.startsWith('video/mp4')
  state = 'inactive'
  mimeType = 'video/mp4'
  seconds = 0
  waiting = []
  start(timeslice) {
    this.state = 'recording'
    this.clock = setInterval(() => {
      this.seconds++
      this.waiting.push(timeslice || this.seconds <= 13 ? 'P' : '-') // picture, or only sound
      if (timeslice) this.give()
    }, 1000)
  }
  give() {
    this.ondataavailable({ data: new Blob(this.waiting.splice(0)) })
  }
  stop() {
    clearInterval(this.clock)
    this.state = 'inactive'
    queueMicrotask(() => {
      this.give()
      this.onstop()
    })
  }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('recording', () => {
  it('keeps the picture until the end of a long take on an iPhone', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('MediaRecorder', SafariRecorder)
    const job = record({})
    vi.advanceTimersByTime(60_000)
    const blob = await job.stop()
    expect(await blob.text()).toBe('P'.repeat(60))
    expect(blob.type).toBe('video/mp4')
  })
})
