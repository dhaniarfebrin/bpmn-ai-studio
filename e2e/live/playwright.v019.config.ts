import { defineConfig } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

// v0.19.0 edit-vs-answer checks with a real model, in the Indonesian UI (see v019-live.spec.ts).
// Run: LIVE_E2E_KEY=<DeepSeek key> LIVE_URL=http://localhost:5340 bunx playwright test -c e2e/live/playwright.v019.config.ts
// Without LIVE_URL it tests the deployed site. Artifacts go to LIVE_E2E_OUT (default: OS temp dir), never into the repo.
export default defineConfig({
  testDir: '.',
  testMatch: /v019-live\.spec\.ts/,
  outputDir: process.env.LIVE_E2E_OUT || path.join(os.tmpdir(), 'bpmn-v019-pw'),
  timeout: 180_000,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.LIVE_URL || 'https://bpmn-ai-studio.pages.dev',
    headless: true,
    acceptDownloads: true,
  },
});
