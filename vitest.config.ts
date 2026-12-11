import { defineConfig } from 'vitest/config'

// One test run for the whole workspace. Every test file runs in Node: the shared rules, the
// server (with real sockets), the statistics and the pure parts of the client.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['shared/src/**/*.test.ts', 'server/src/**/*.test.ts', 'client/src/**/*.test.ts', 'scripts/**/*.test.ts', 'games/*/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
})
