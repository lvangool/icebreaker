import { defineConfig } from 'vitest/config'

export default defineConfig({
  build: { outDir: 'dist/client', target: 'es2022', chunkSizeWarningLimit: 4000 },
  worker: { format: 'es' },
  server: { host: true, proxy: { '/play': { target: `http://localhost:${process.env.GAME_PORT ?? 8080}`, ws: true } } },
  test: {
    // the physics takes seconds, and far longer on a busy build machine
    testTimeout: 60_000,
    include: ['tests/**/*.test.ts'],
  },
})
