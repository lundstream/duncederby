// Development: the game server with restart on change (port 8090) and the Vite dev server with hot
// reload (port 5173, forwarding the socket and the API to the server). Ctrl+C stops both.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const children = []

function run(name, command, args, cwd, env = process.env) {
  const child = spawn(command, args, { cwd, env, stdio: 'inherit', shell: process.platform === 'win32' })
  child.on('exit', (code) => {
    console.log(`[dev] ${name} exited with ${code}`)
    stop()
  })
  children.push(child)
}

function stop() {
  for (const c of children) if (c.exitCode === null) c.kill()
  process.exit(0)
}

process.on('SIGINT', stop)
// This is the command for developing: its server has the developer tools unless APP_ENV says otherwise.
const serverEnv = { ...process.env, APP_ENV: process.env.APP_ENV || 'dev' }
run(
  'server',
  'node',
  ['--watch-path=server/src', '--watch-path=shared/src', '--experimental-strip-types', '--no-warnings', 'server/src/main.ts'],
  root,
  serverEnv,
)
run('vite', 'npm', ['run', 'dev', '-w', '@duncederby/client'], root)
