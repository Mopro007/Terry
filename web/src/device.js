const SYSTEMS = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/CrOS/, 'Chromebook'],
  [/Macintosh/, 'Mac'],
  [/Linux/, 'Linux'],
]
// The order matters: every browser also names the ones it descends from.
const BROWSERS = [
  [/Edg(?:A|iOS)?\//, 'Edge'],
  [/OPR\/|OPT\//, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\/|AppleWebKit\//, 'Safari'],
]
const find = (list, agent) => list.find(([pattern]) => pattern.test(agent))?.[1]

/** A short description of this device for a problem report, such as "iPhone, Safari, installed app, 430 × 932". */
export function describe({ agent, touch, installed, width, height }) {
  // An iPad says that it is a Mac, but no Mac has a touch screen.
  const system = /Macintosh/.test(agent) && touch ? 'iPad' : (find(SYSTEMS, agent) ?? 'Unknown device')
  return [system, find(BROWSERS, agent) ?? 'unknown browser', installed ? 'installed app' : 'in the browser', `${width} × ${height}`].join(', ')
}

export const thisDevice = () =>
  describe({
    agent: navigator.userAgent,
    touch: navigator.maxTouchPoints > 1,
    installed: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
    width: innerWidth,
    height: innerHeight,
  })
