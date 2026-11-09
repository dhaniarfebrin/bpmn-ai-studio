import { defineConfig } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

// v0.17.0 checks on the deployed site, in the Indonesian UI, with casual prompts (see v017-live.spec.ts).
// Run: LIVE_E2E_KEY=<DeepSeek key> bunx playwright test -c e2e/live/playwright.v017.config.ts
// LIVE_URL tests another site. Artifacts go to LIVE_E2E_OUT (default: OS temp dir), never into the repo.
export default defineConfig({
  testDir: '.',
  testMatch: /v017-live\.spec\.ts/,
  outputDir: process.env.LIVE_E2E_OUT || path.join(os.tmpdir(), 'bpmn-v017-pw'),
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
