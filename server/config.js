import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
dotenv.config({ path: path.join(ROOT, '.env'), quiet: true })

const env = process.env
export const production = Boolean(env.RENDER) || env.NODE_ENV === 'production'

/** Render gives only the name of the other service, such as terry-ai-x1y2. */
const aiUrl = (value) => (value.includes('://') ? value.replace(/\/$/, '') : `https://${value}.onrender.com`)

export const config = {
  port: Number(env.PORT || 3000),
  // On your own computer only this computer can open Terry. A host has to accept outside traffic.
  host: env.HOST || (production ? '0.0.0.0' : '127.0.0.1'),
  mongoUri: env.MONGODB_URI || '',
  aiUrl: aiUrl(env.AI_URL || 'http://127.0.0.1:8000'),
  // terry-ai fetches its tasks from here.
  webUrl: env.RENDER_EXTERNAL_URL || `http://127.0.0.1:${Number(env.PORT || 3000)}`,
  secret: env.INTERNAL_SECRET || (production ? '' : 'local-development-only'),
  setupCode: env.SETUP_CODE || '',
  // Encrypts people's AI keys. Without it, Terry runs but refuses to store keys.
  keysSecret: env.KEYS_SECRET || (production ? '' : 'local-development-only'),
  // Emails go through the owner's Google Apps Script, see scripts/mail.gs. Without it nobody new can sign up.
  mailUrl: env.MAIL_URL || '',
  mailSecret: env.MAIL_SECRET || '',
}

export function checkConfig() {
  if (!production) return
  const missing = [
    ['MONGODB_URI', config.mongoUri],
    ['INTERNAL_SECRET', config.secret],
    ['SETUP_CODE', config.setupCode],
  ].filter(([, value]) => !value)
  if (missing.length) throw new Error(`Set these environment variables: ${missing.map(([name]) => name).join(', ')}`)
}

// Same defaults as ai/terry_ai/sources.py and prompts.py. Here they are the starting point you edit in Settings.
export const DEFAULT_KEYWORDS = [
  'spiking neural network', 'neuromorphic', 'hippocampus', 'hippocampal', 'predictive coding', 'brain-inspired',
  'synaptic plasticity', 'dendritic', 'brain-computer interface', 'brain-machine interface', 'neural decoding',
  'intracortical', 'EEG', 'fMRI', 'connectome',
]
export const DEFAULT_RUBRIC = `- 75 to 100: core. New AI inspired by a neuroscience discovery, such as spiking networks or hippocampus-inspired memory. Area: core
- 55 to 85: brain-computer interfaces that use AI. Area: bci
- 55 to 85: AI used to analyze brain data. Area: brain_data
- Under 50: general AI, or neuroscience with no AI link. Area: other`

/** Models you can choose in the app. The cost is a measured estimate for one script with its review. */
export const MODELS = [
  { id: 'claude-opus-5-6', name: 'Claude Opus 5.6', provider: 'claude', about: 'about $0.32' },
  { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', provider: 'claude', about: 'about half of Opus' },
  { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', provider: 'gemini', about: 'has a free tier' },
  { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon', provider: 'gemini', about: 'paid only' },
  { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', provider: 'openai', about: 'about half of Opus' },
  { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', provider: 'openai', about: 'about a quarter of Opus' },
  { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', provider: 'openai', about: 'about twice Opus' },
]
export const BRIEF_MODELS = [
  { id: 'auto', name: 'Cheapest one with a key', provider: null },
  { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite', provider: 'gemini' },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', provider: 'claude' },
  { id: 'gpt-6-luna', name: 'GPT-6 Luna', provider: 'openai' },
]
export const providerOf = (id) => [...MODELS, ...BRIEF_MODELS].find((m) => m.id === id)?.provider
/** Old bills can name a model that is no longer in the lists. */
export const MODEL_PREFIX = { claude: 'claude-', gemini: 'gemini-', openai: 'gpt-' }
export const modelName = (id) => [...MODELS, ...BRIEF_MODELS].find((m) => m.id === id)?.name ?? id
