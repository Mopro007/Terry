/** The script styles Terry suggests. The person can also write a structure of their own. */
import { HttpError } from './errors.js'

export const OWN = 'own'
export const MAX_STRUCTURE = 2000

/** `opening` shows how a script in this style could start. All of them are about the brain and energy, so they compare well. */
export const STYLES = [
  {
    id: 'honest', name: 'The honest take', about: 'A big surprise, one story, and what you really think of it.',
    beats: [
      'Open with the most surprising true fact in the paper.',
      'React to it in the first person and ask what the viewer is thinking.',
      'Tell one story that leads to the paper’s idea.',
      'Say what is still early or uncertain, then close with your own view.',
    ],
    opening: 'Two million homes. That’s how much electricity one of the biggest AI data centers being built will use. Your brain? About twenty watts.',
  },
  {
    id: 'story', name: 'The story', about: 'One scene with a problem, a turn and an ending.',
    beats: [
      'Open inside a scene: someone faces a concrete problem.',
      'Raise the stakes: why the usual way does not work.',
      'Turn the story with the idea from the paper.',
      'Show what changed, with the main result.',
      'End on what this could mean next, including what is not solved yet.',
    ],
    opening: 'Japan made its bullet train better by studying birds.',
  },
  {
    id: 'explainer', name: 'The explainer', about: 'One idea made clear, step by step.',
    beats: [
      'Open with the gap or puzzle that the paper explains.',
      'Give the one piece of background the viewer needs.',
      'Explain how it works in two or three steps, with one everyday analogy.',
      'Give the main result and its limit.',
      'Close with who should care, and why.',
    ],
    opening: 'Your brain runs on about twenty watts. So why does AI need so much more?',
  },
  {
    id: 'myth', name: 'Myth and fact', about: 'Start from what people assume, then show what the paper found.',
    beats: [
      'Open with an assumption that the paper itself questions. Do not invent one, and do not claim that everyone believes it.',
      'Say plainly what the paper found instead.',
      'Show the evidence in one or two concrete details.',
      'Say what is still true about the old idea, or what the paper does not settle.',
      'Close with the corrected version in one short sentence.',
    ],
    opening: 'More intelligence must need more power, right? Your brain runs on about twenty watts.',
  },
  {
    id: 'questions', name: 'Three questions', about: 'You ask what the viewer would ask, and answer each one.',
    beats: [
      'Open with the question that the paper answers, in the viewer’s words.',
      'Answer it in one or two sentences.',
      'Ask and answer how the researchers know.',
      'Ask and answer what the catch is.',
      'Close with the question that is still open.',
    ],
    opening: 'How does your brain do all of this on about twenty watts?',
  },
  {
    id: 'countdown', name: 'Three takeaways', about: 'A quick countdown that saves the best for last.',
    beats: [
      'Open by promising three things from this paper, and hint at the last one.',
      'Three: a useful detail or the background, in two sentences.',
      'Two: how it works, with one analogy.',
      'One: the most surprising result, with its limit.',
      'Close with one sentence that ties the three together.',
    ],
    opening: 'Three things your brain can teach AI about energy. The last one surprised me.',
  },
]

export const HOME = STYLES[0].id

/** Check what the app sent and return the style to store: `{ id, name, structure }`. */
export function readStyle(value) {
  const { id = HOME, structure } = value ?? {}
  if (id === OWN) {
    if (typeof structure !== 'string' || !structure.trim() || structure.length > MAX_STRUCTURE) {
      throw new HttpError(400, 'Describe your structure, in up to 2,000 characters.')
    }
    return { id, name: 'Your own structure', structure: structure.trim() }
  }
  const style = STYLES.find((s) => s.id === id)
  if (!style) throw new HttpError(400, 'Choose a style from the list, or describe your own.')
  // An empty structure means the full home style that Python keeps in ai/terry_ai/style/structure.md.
  return { id, name: style.name, structure: id === HOME ? '' : style.beats.map((beat) => `- ${beat}`).join('\n') }
}
