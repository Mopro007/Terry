import { expect, test } from 'vitest'
import { deviceOf, insideApp } from '../src/install.js'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'
const PIXEL = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'

test('each device gets its own install steps', () => {
  expect(deviceOf({ userAgent: IPHONE, maxTouchPoints: 5 })).toBe('iphone')
  expect(deviceOf({ userAgent: PIXEL, maxTouchPoints: 5 })).toBe('android')
  expect(deviceOf({ userAgent: MAC, maxTouchPoints: 0 })).toBe('computer')
  // An iPad asks for desktop pages by default and calls itself a Mac.
  expect(deviceOf({ userAgent: MAC, maxTouchPoints: 5 })).toBe('iphone')
})

test('browsers inside other apps are recognised, because they cannot install Terry', () => {
  expect(insideApp({ userAgent: `${IPHONE} Instagram 350.0` })).toBe('Instagram')
  expect(insideApp({ userAgent: `${PIXEL} [LinkedInApp]` })).toBe('LinkedIn')
  expect(insideApp({ userAgent: IPHONE })).toBe(null)
})
