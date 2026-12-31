import fs from 'node:fs'
import path from 'node:path'
import express from 'express'
import { production, ROOT } from './config.js'
import { HttpError } from './errors.js'
import { internal } from './internal.js'
import { api } from './routes.js'
import { tick } from './runs.js'

const WEB = path.join(ROOT, 'web', 'dist')

const HEADERS = {
  'Content-Security-Policy':
    // The phone downloads the speech model for captions and the songs from Hugging Face. The model runs with WebAssembly.
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' https://huggingface.co https://*.hf.co; img-src 'self' data: blob:; media-src 'self' blob: https://huggingface.co https://*.hf.co; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
  'Permissions-Policy': 'camera=(self), microphone=(self), screen-wake-lock=(self)',
  'Referrer-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  ...(production && { 'Strict-Transport-Security': 'max-age=31536000' }),
}

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', production ? 1 : false)
  app.use((_req, res, next) => {
    res.set(HEADERS)
    next()
  })

  app.get('/health', (_req, res) => {
    res.json({ ok: true })
    tick().catch((error) => console.error('Tick failed:', error))
  })
  app.use('/internal', express.json({ limit: '10mb' }), internal)
  app.use('/api', express.json({ limit: '200kb' }), (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  }, api)

  app.use(
    express.static(WEB, {
      index: false,
      setHeaders(res, file) {
        // Files in assets/ have a hash in their name. Everything else has to be checked each time.
        res.set('Cache-Control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache')
      },
    }),
  )
  app.get('/{*page}', (req, res) => {
    if (path.extname(req.path)) throw new HttpError(404, 'Not found.')
    if (!fs.existsSync(path.join(WEB, 'index.html'))) throw new HttpError(503, 'The website is not built yet. Run: npm run build')
    res.set('Cache-Control', 'no-cache').sendFile(path.join(WEB, 'index.html'))
  })

  // Four arguments make this Express's error handler.
  app.use((error, _req, res, _next) => {
    const status = error instanceof HttpError ? error.status : error.type?.startsWith('entity.') ? error.status : 500
    if (status === 500) console.error(error)
    if (res.headersSent) return res.end()
    res.status(status).json({ error: status === 500 ? 'Something went wrong. Please try again.' : error.message })
  })
  return app
}
