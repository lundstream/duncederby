/**
 * Starts the game server from the environment (see the README for every variable):
 * APP_ENV, PORT, LOG_DIR, ROUND_MS, MAX_ROOMS, MAX_ROOM_PLAYERS, ORGANIZER_TOKEN, ADMIN_TOKEN, PUBLIC_URL.
 * Serves the built client from client/dist.
 *   node --experimental-strip-types server/src/main.ts
 */
import { fileURLToPath } from 'node:url'
import { createGameServer } from './app.ts'
import { appEnvIsUnknown } from './app-env.ts'
import { type ServerConfig, configFromEnv } from './config.ts'

const clientDir = fileURLToPath(new URL('../../client/dist', import.meta.url))
let config: ServerConfig
try {
  config = configFromEnv(process.env, clientDir)
} catch (e) {
  // A wrong setting stops the server at start, with the reason (never the value).
  console.error(`Dunce Derby server not started: ${(e as Error).message}`)
  process.exit(1)
}
if (appEnvIsUnknown(process.env.APP_ENV)) console.warn('APP_ENV is neither dev nor play: this server runs as play.')
const server = await createGameServer(config)

let stopping = false
const stop = async (): Promise<void> => {
  if (stopping) return
  stopping = true
  await server.close()
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
