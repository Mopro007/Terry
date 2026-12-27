/** Approved scripts are also kept on this device, so the teleprompter works without internet. */
const KEY = 'terry:approved-scripts'

export const keepScripts = (scripts) => {
  const ready = scripts
    .filter((s) => ['approved', 'filmed'].includes(s.status))
    .map(({ id, paper, title, hook, body, status, pronunciations }) => ({ id, paper, title, hook, body, status, pronunciations }))
  try {
    localStorage.setItem(KEY, JSON.stringify(ready))
  } catch {
    /* private browsing or no space: only offline use is lost */
  }
}

export function savedScripts() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? []
  } catch {
    return []
  }
}

export const clearSaved = () => localStorage.removeItem(KEY)
