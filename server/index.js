import { createApp } from './app.js'
import { checkConfig, config } from './config.js'
import { connect, disconnect } from './db.js'
import { checkAi, tick } from './runs.js'

checkConfig()
await connect()
const server = createApp().listen(config.port, config.host, (error) => {
  if (error) throw error
  console.log(`Terry is ready: http://localhost:${config.port}`)
})

const report = (error) => console.error(error)
checkAi().catch(report)
const timer = setInterval(() => tick().catch(report), 60_000)

async function stop() {
  clearInterval(timer)
  server.close()
  server.closeAllConnections()
  await disconnect()
  process.exit(0)
}
process.once('SIGTERM', stop)
process.once('SIGINT', stop)
