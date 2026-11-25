import { defineConfig } from '@playwright/test';

// Article screenshots of the video walkthrough (untracked harness).
// Same servers as the e2e config (production build + mock LLM) on ports of their own, so both can run side by side.
const port = Number(process.env.E2E_PORT || 5311);
const mockPort = Number(process.env.MOCK_LLM_PORT || 4511);

export default defineConfig({
  testDir: '.',
  testMatch: /article-video\.spec\.ts/,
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
      env: { VITE_STORAGE_IDB: process.env.E2E_STORAGE_IDB ?? '0' },
      cwd: '../..',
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
