/** Light, dark, or the same as the device. The choice stays on this device. */
const KEY = 'terry:theme'
export const THEMES = [
  ['system', 'System'],
  ['light', 'Light'],
  ['dark', 'Dark'],
]

export function savedTheme() {
  try {
    const saved = localStorage.getItem(KEY)
    return THEMES.some(([key]) => key === saved) ? saved : 'system'
  } catch {
    return 'system'
  }
}

export function applyTheme(theme = savedTheme()) {
  const page = document.documentElement
  if (theme === 'system') delete page.dataset.theme
  else page.dataset.theme = theme
}

/** Change the theme. The new one opens as a circle from the point that was pressed. */
export async function changeTheme(theme, from) {
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    /* the change still works until the page closes */
  }
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return applyTheme(theme)
  const page = document.documentElement
  const box = from.getBoundingClientRect()
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
  page.classList.add('theming')
  const change = document.startViewTransition(() => applyTheme(theme))
  try {
    await change.ready
    page.animate(
      { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 500, easing: 'cubic-bezier(.22,1,.36,1)', pseudoElement: '::view-transition-new(root)' },
    )
    await change.finished
  } catch {
    /* a second press skips the first animation */
  }
  page.classList.remove('theming')
}
