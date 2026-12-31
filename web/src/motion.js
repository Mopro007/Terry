import { useEffect, useRef, useState } from 'react'

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** How much of `text` is typed so far. Text that grows, such as an answer that is still arriving, keeps typing from where it was. */
export function useTyped(text, { on = true, pace = 28, most = 1200 } = {}) {
  const [count, setCount] = useState(on && !calm() ? 0 : text.length)
  const at = useRef({ text, count })
  useEffect(() => {
    const now = at.current
    if (!text.startsWith(now.text)) now.count = 0
    now.text = text
    if (!on || calm()) now.count = text.length
    setCount(Math.floor(now.count))
    if (now.count >= text.length) return
    // Long text types faster, so nobody waits longer than `most`.
    const speed = Math.max(1 / pace, (text.length - now.count) / most)
    let last = performance.now()
    let frame = requestAnimationFrame(function step(time) {
      now.count = Math.min(text.length, now.count + Math.max(0, time - last) * speed)
      last = time
      setCount(Math.floor(now.count))
      if (now.count < text.length) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [text, on, pace, most])
  return Math.min(count, text.length)
}

/** Let the open dialog leave the screen, then do `then`. */
export function leave(then) {
  const dialog = [...document.querySelectorAll('dialog[open]')].at(-1)
  if (!dialog || calm()) return then()
  const phone = matchMedia('(max-width: 899px)').matches
  dialog
    .animate({ opacity: 0, transform: phone ? 'translateY(12%)' : 'scale(.97)' }, { duration: 160, easing: 'ease-in', fill: 'forwards' })
    .finished.then(then, then)
}
