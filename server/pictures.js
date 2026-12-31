/** Pictures of the first page of papers, from terry-ai. */
import * as ai from './ai.js'
import { forPython } from './scripts.js'

const MOST = 6 // each is about half a megabyte, and the free server has little memory
const saved = new Map()

/** { image, width, height, title, abstract }, or null when there is no PDF that Terry may use. */
export async function pagePicture(paper) {
  const key = String(paper._id)
  if (saved.has(key)) return saved.get(key)
  try {
    const { result } = await (await ai.send('/picture', { paper: forPython(paper) })).json()
    saved.set(key, result)
    if (saved.size > MOST) saved.delete(saved.keys().next().value)
    return result
  } catch (error) {
    // Not saved, so the next video tries again. The app shows the title and abstract by itself then.
    console.warn(`No picture of paper ${key}:`, error.message)
    return null
  }
}
