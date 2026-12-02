import { defineConfig } from 'vitest/config'

// Pure TypeScript only: geometry, schema, adapters. One worker, never watch mode (shared machine).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tests/unit/**/*.test.ts'],
    exclude: ['src/modules/**', 'node_modules/**'],
    pool: 'threads',
    maxWorkers: 1,
    fileParallelism: false,
  },
})
