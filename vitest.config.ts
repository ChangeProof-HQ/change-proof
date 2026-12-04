import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    testTimeout: 15000,
    // Every spec boots its own jsdom environment. An unbounded fork pool (one worker per CPU)
    // starves the heaviest UI specs on a loaded machine, so cap concurrency while keeping
    // per-file isolation (issue #166).
    pool: 'forks',
    maxWorkers: 4,
    isolate: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'migrations/**/*.test.ts', 'evals/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      exclude: ['node_modules/', 'dist/', 'src/test/'],
    },
  },
});
