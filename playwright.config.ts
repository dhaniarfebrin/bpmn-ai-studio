import { defineConfig } from '@playwright/test';

// Parallel worktrees run E2E side by side, so both servers take their port from env.
const port = Number(process.env.E2E_PORT || 4173);
// An empty value overrides .env.local: the main suite tests the app without the optional cloud layer.
const noCloud = { VITE_STORAGE_IDB: process.env.E2E_STORAGE_IDB ?? '0', VITE_API_URL: '', VITE_FIREBASE_API_KEY: '', VITE_FIREBASE_AUTH_DOMAIN: '', VITE_FIREBASE_PROJECT_ID: '' };
const mockPort = Number(process.env.MOCK_LLM_PORT || 4321);
// Default: serve a production build (what ships; no cold compile under parallel load). E2E_SERVER=dev uses the Vite dev server.
const server = process.env.E2E_SERVER === 'dev' ? 'dev' : 'preview';
const feedbackUrl = 'https://example.com/form';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  testIgnore: ['**/live/**', '**/cloud/**', '**/idb/**'], // cloud specs run through e2e/cloud/playwright.cloud.config.ts, IndexedDB specs through e2e/idb/playwright.idb.config.ts
  fullyParallel: true,
  workers: Number(process.env.E2E_WORKERS) || (process.env.CI ? 2 : 4),
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${port}`,
    headless: true,
    viewport: { width: 1280, height: 900 },
    trace: 'retain-on-failure',
  },
  webServer: [
    server === 'dev'
      ? {
          command: `bun run dev -- --port ${port} --strictPort`,
          env: { VITE_FEEDBACK_URL: feedbackUrl, ...noCloud },
          url: `http://localhost:${port}`,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        }
      : {
          // Own outDir per port (dist/ is the release build). Never reuse: a reused server serves an old build.
          command: `bunx vite build --outDir dist-e2e/${port} --emptyOutDir && bunx vite preview --outDir dist-e2e/${port} --port ${port} --strictPort`,
          env: { VITE_FEEDBACK_URL: feedbackUrl, ...noCloud },
          url: `http://localhost:${port}`,
          reuseExistingServer: false,
          timeout: 120_000,
        },
    {
      command: 'node e2e/mock-llm-server.mjs',
      url: `http://127.0.0.1:${mockPort}/w0/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
});
