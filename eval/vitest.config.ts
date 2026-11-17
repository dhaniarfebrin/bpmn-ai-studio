import path from 'node:path';
import { defineConfig } from 'vitest/config';
import { buildDefines } from '../buildInfo';

export default defineConfig({
  define: buildDefines(),
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '../src'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['eval/**/*.eval.test.ts'],
    testTimeout: 300_000,
  },
});
