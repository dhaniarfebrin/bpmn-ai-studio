import { defineConfig } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

// Tester-kit walkthrough (see tester-kit.spec.ts). Local production build by default; LIVE_URL tests a deployed site.
// No mock LLM: model steps need LIVE_E2E_KEY and are skipped without it.
const port = Number(process.env.E2E_PORT || 5340);

export default defineConfig({
  testDir: '.',
  testMatch: /tester-kit\.spec\.ts/,
  outputDir: process.env.LIVE_E2E_OUT || path.join(os.tmpdir(), 'bpmn-tester-kit-pw'),
  timeout: 180_000,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.LIVE_URL || `http://localhost:${port}`,
    headless: true,
    acceptDownloads: true,
  },
  webServer: process.env.LIVE_URL
    ? undefined
    : {
        command: `bunx vite build --outDir dist-e2e/${port} --emptyOutDir && bunx vite preview --outDir dist-e2e/${port} --port ${port} --strictPort`,
        url: `http://localhost:${port}`,
        env: { VITE_STORAGE_IDB: process.env.E2E_STORAGE_IDB ?? '0' },
        cwd: '../..',
        reuseExistingServer: false,
        timeout: 120_000,
      },
});
