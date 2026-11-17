import path from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { buildDefines } from './buildInfo';

export default defineConfig({
  plugins: [react()],
  define: buildDefines(),
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    // A developer's .env.local would turn the cloud on in every test (Studio becomes the default provider); tests that need it stub the vars.
    env: { VITE_API_URL: '', VITE_FIREBASE_API_KEY: '', VITE_FIREBASE_AUTH_DOMAIN: '', VITE_FIREBASE_PROJECT_ID: '' },
    clearMocks: true,
    restoreMocks: true,
  },
});
