/**
 * Starts the game server from the environment: PORT (8090), LOG_DIR (data), ROUND_MS (15000),
 * MAX_ROOMS, MAX_ROOM_PLAYERS. Serves the built client from client/dist.
 *   node --experimental-strip-types server/src/main.ts
 */
import { fileURLToPath } from 'node:url'
import { createGameServer } from './app.ts'
import { configFromEnv } from './config.ts'

const clientDir = fileURLToPath(new URL('../../client/dist', import.meta.url))
const server = await createGameServer(configFromEnv(process.env, clientDir))

let stopping = false
const stop = async (): Promise<void> => {
  if (stopping) return
  stopping = true
  await server.close()
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
