import { expect, it } from 'vitest'
import { describe as device } from '../src/device.js'

const size = { width: 430, height: 932 }
it.each([
  ['iPhone, Safari, installed app', { installed: true, touch: true, agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148' }],
  ['iPhone, Chrome, in the browser', { touch: true, agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1' }],
  ['iPad, Safari, in the browser', { touch: true, agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15' }],
  ['Mac, Safari, in the browser', { touch: false, agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15' }],
  ['Android, Samsung Internet, in the browser', { touch: true, agent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36' }],
  ['Windows, Edge, in the browser', { agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0' }],
  ['Unknown device, unknown browser, in the browser', { agent: '' }],
])('describes %s', (expected, given) => {
  expect(device({ ...size, ...given })).toBe(`${expected}, 430 × 932`)
})
