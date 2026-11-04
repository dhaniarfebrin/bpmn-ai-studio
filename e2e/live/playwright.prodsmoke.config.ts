import { defineConfig } from '@playwright/test';

// Production smoke (v0.5.2). Live site, real provider, key only from env LIVE_EVAL_KEY.
// Run: set -a; source <env file>; set +a; PROD_SMOKE_OUT=<dir> bunx playwright test -c e2e/live/playwright.prodsmoke.config.ts
import os from 'node:os';
import path from 'node:path';

export default defineConfig({
  testDir: '.',
  testMatch: /prod-smoke-v052\.spec\.ts/,
  outputDir: path.join(os.tmpdir(), 'bpmn-prod-smoke-pw'),
  timeout: 240_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.LIVE_URL || 'https://bpmn-ai-studio.pages.dev',
    headless: true,
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
});
