import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    testTimeout: 30000,
    pool: 'forks',
    maxWorkers: 2,
    isolate: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['tests/phase-3/**/*.test.{ts,tsx}'],
  },
});
