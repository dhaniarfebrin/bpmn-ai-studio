import { defineConfig } from '@playwright/test';

// README screenshots (docs/screenshots/*.png). Not part of `bun run e2e`: run `bun run screenshots`.
// Same servers as the e2e config (production build + mock LLM) on ports of their own, so both can run side by side.
const port = Number(process.env.E2E_PORT || 5311);
const mockPort = Number(process.env.MOCK_LLM_PORT || 4511);
process.env.MOCK_LLM_PORT = String(mockPort); // the mock server and the e2e helpers read the port from here

export default defineConfig({
  testDir: '.',
  testMatch: 'readme.spec.ts',
  timeout: 90_000,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${port}`,
    headless: true,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: 'light',
    reducedMotion: 'reduce',
  },
  webServer: [
    {
      command: `bunx vite build --outDir dist-e2e/${port} --emptyOutDir && bunx vite preview --outDir dist-e2e/${port} --port ${port} --strictPort`,
      url: `http://localhost:${port}`,
      cwd: '../..',
      // Empty values override .env.local: the shots show the plain editor, not the signed-out landing. The local build
      // adds "Continue with ChatGPT"; with no local server behind it the app counts as signed out, so no account shows.
      env: { VITE_LOCAL_SERVER: '1', VITE_STORAGE_IDB: process.env.E2E_STORAGE_IDB ?? '0', VITE_API_URL: '', VITE_FIREBASE_API_KEY: '', VITE_FIREBASE_AUTH_DOMAIN: '', VITE_FIREBASE_PROJECT_ID: '' },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: 'node e2e/mock-llm-server.mjs',
      url: `http://127.0.0.1:${mockPort}/w0/health`,
      cwd: '../..',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
});
