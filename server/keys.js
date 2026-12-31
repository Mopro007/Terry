/** People's own AI keys. They are encrypted before they reach the database, and the app never shows them again. */
import crypto from 'node:crypto'
import { config } from './config.js'
import { AiKey } from './db.js'
import { HttpError } from './errors.js'

export const PROVIDERS = { claude: 'Claude', gemini: 'Gemini', openai: 'OpenAI' }

const IV = 12
const TAG = 16
const cipherKey = () => Buffer.from(crypto.hkdfSync('sha256', config.keysSecret, '', 'terry ai keys', 32))
// Tied to its owner, so a copied record can't be used in another account.
const label = (userId, provider) => Buffer.from(`${userId}:${provider}`)

function encrypt(userId, provider, key) {
  const iv = crypto.randomBytes(IV)
  const cipher = crypto.createCipheriv('aes-256-gcm', cipherKey(), iv).setAAD(label(userId, provider))
  const data = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
}

function decrypt(userId, provider, secret) {
  const raw = Buffer.from(secret, 'base64')
  const decipher = crypto
    .createDecipheriv('aes-256-gcm', cipherKey(), raw.subarray(0, IV), { authTagLength: TAG })
    .setAAD(label(userId, provider))
    .setAuthTag(raw.subarray(IV, IV + TAG))
  return Buffer.concat([decipher.update(raw.subarray(IV + TAG)), decipher.final()]).toString('utf8')
}

/** The keys in plain text, only for a request to terry-ai. One that can't be read counts as missing. */
export async function readKeys(userId) {
  const keys = {}
  for (const { provider, secret } of await AiKey.find({ userId }).lean()) {
    try {
      keys[provider] = decrypt(userId, provider, secret)
    } catch {
      console.warn(`A saved ${provider} key can't be read. Was KEYS_SECRET changed?`)
    }
  }
  return keys
}

export function checkFormat(key) {
  const clean = typeof key === 'string' ? key.trim() : ''
  if (!/^[\x21-\x7e]{20,300}$/.test(clean)) throw new HttpError(400, 'That doesn’t look like an API key. Copy it again, all of it.')
  if (!config.keysSecret) throw new HttpError(503, 'Terry can’t store keys yet. KEYS_SECRET is missing in Render.')
  return clean
}

export const saveKey = (userId, provider, key) =>
  AiKey.updateOne({ userId, provider }, { secret: encrypt(userId, provider, key), ending: key.slice(-4) }, { upsert: true })

export const removeKey = (userId, provider) => AiKey.deleteOne({ userId, provider })
export const keyEndings = async (userId) =>
  Object.fromEntries((await AiKey.find({ userId }, 'provider ending').lean()).map((k) => [k.provider, k.ending]))
