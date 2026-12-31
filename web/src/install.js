import { useSyncExternalStore } from 'react'

/**
 * Installing Terry as an app. Chrome and Edge offer it with an event, which can come before React has drawn anything.
 * Safari has no such offer, so people there follow the steps on the page.
 */
let offer = null
let state = 'steps' // 'ready': one tap installs Terry. 'steps': only the browser's own menu can. 'done': just installed.
const readers = new Set()
function become(next) {
  state = next
  readers.forEach((read) => read())
}
globalThis.window?.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  offer = event
  become('ready')
})
globalThis.window?.addEventListener('appinstalled', () => become('done'))

const listen = (read) => {
  readers.add(read)
  return () => readers.delete(read)
}
export const useInstall = () => useSyncExternalStore(listen, () => state)

/** Ask the browser to install Terry. A browser's offer works once, so after a "no" only the steps are left. */
export async function install() {
  const asked = offer
  offer = null
  await asked.prompt()
  const { outcome } = await asked.userChoice
  if (state === 'ready') become(outcome === 'accepted' ? 'done' : 'steps')
}

/** True in the installed app, false in a browser tab. */
export const isApp = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true

/** 'iphone', 'android' or 'computer'. An iPad says that it is a Mac, but a Mac has no touch screen. */
export function deviceOf({ userAgent, maxTouchPoints = 0 }) {
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'iphone'
  return /Android/.test(userAgent) ? 'android' : 'computer'
}

/** Links opened inside these apps show in a small browser that can't install anything. */
const INSIDE = [
  [/Instagram/, 'Instagram'],
  [/LinkedInApp/, 'LinkedIn'],
  [/musical_ly|BytedanceWebview|TikTok/i, 'TikTok'],
  [/FBAN|FBAV|FB_IAB/, 'Facebook'],
]
export const insideApp = ({ userAgent }) => INSIDE.find(([sign]) => sign.test(userAgent))?.[1] ?? null
