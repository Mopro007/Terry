/** npm run setup: install everything and create .env. Safe to run again. */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const run = (command, args, cwd = root) =>
  execFileSync(command, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' })

const env = path.join(root, '.env')
if (!fs.existsSync(env)) fs.copyFileSync(path.join(root, '.env.example'), env, fs.constants.COPYFILE_EXCL)

run('npm', ['install'])
try {
  run('uv', ['sync'], path.join(root, 'ai'))
} catch (error) {
  if (error.code !== 'ENOENT' && process.platform !== 'win32') throw error
  console.error('\nTerry needs uv for its Python part. Install it, then run "npm run setup" again:')
  console.error('https://docs.astral.sh/uv/getting-started/installation/')
  process.exit(1)
}

console.log(`
Done. Start Terry with:  npm start

It works with sample papers right away. For real ones, paste your Claude API key into this file and restart:
${env}
`)
