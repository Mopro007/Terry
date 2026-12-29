/** The last take that is not saved yet stays on this device, in case the phone closes the page. */
const KEY = 'last-take'

function store(mode, work) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('terry', 1)
    opening.onupgradeneeded = () => opening.result.createObjectStore('takes')
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      const db = opening.result
      const change = db.transaction('takes', mode)
      const request = work(change.objectStore('takes'))
      const end = (settle, value) => {
        db.close()
        settle(value)
      }
      change.oncomplete = () => end(resolve, request.result)
      change.onabort = () => end(reject, change.error)
    }
  })
}

// Without space or in private browsing there is no spare copy. The take still works while the page is open.
const quiet = (work) => work.catch(() => null)

/** `take`: { file, title, text } */
export const keepDraft = (take) => quiet(store('readwrite', (takes) => takes.put(take, KEY)))
export const draft = () => quiet(store('readonly', (takes) => takes.get(KEY)))
export const dropDraft = () => quiet(store('readwrite', (takes) => takes.delete(KEY)))
