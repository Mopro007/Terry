/** npm start: build the website, then run the web server and the Python service together. */
import { spawn, spawnSync } from 'node:child_process'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const dev = process.argv.includes('--dev')
const vite = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')

if (!dev) {
  const build = spawnSync(process.execPath, [vite, 'build', 'web', '--logLevel', 'warn'], { cwd: root, stdio: 'inherit' })
  if (build.status) process.exit(build.status)
}

const uvicorn = ['run', 'uvicorn', 'terry_ai.server:app', '--port', '8000', '--log-level', 'warning', ...(dev ? ['--reload'] : [])]
const programs = [
  ['web', process.execPath, [...(dev ? ['--watch-path=server'] : []), 'server/index.js'], root],
  ['ai', 'uv', uvicorn, path.join(root, 'ai')],
  ...(dev ? [['vite', process.execPath, [vite, 'web'], root]] : []),
]

let stopping = false
const children = programs.map(([name, command, args, cwd]) => {
  const child = spawn(command, args, { cwd, stdio: 'inherit' })
  child.on('error', (error) => stop(error.code === 'ENOENT' ? `${command} is not installed. Run: npm run setup` : error.message))
  child.on('exit', (code) => stop(`The ${name} program stopped (code ${code}).`))
  return child
})

function stop(reason) {
  if (stopping) return
  stopping = true
  if (reason) console.error(reason)
  process.exitCode = reason ? 1 : 0
  for (const child of children) child.kill('SIGTERM')
}
process.on('SIGINT', () => stop())
process.on('SIGTERM', () => stop())
