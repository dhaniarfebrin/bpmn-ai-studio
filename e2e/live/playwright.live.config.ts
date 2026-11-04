import { defineConfig } from '@playwright/test';

// Live E2E against the deployed site. No webServer, no mock LLM.
// Run: LIVE_E2E_KEY=<deepseek key> bunx playwright test -c e2e/live/playwright.live.config.ts
// Artifacts go to LIVE_E2E_OUT (default: OS temp dir) so nothing lands in the repo.
import os from 'node:os';
import path from 'node:path';

export default defineConfig({
  testDir: '.',
  testMatch: /live-site\.spec\.ts/,
  outputDir: process.env.LIVE_E2E_OUT || path.join(os.tmpdir(), 'bpmn-live-e2e'),
  timeout: 180_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.LIVE_URL || 'https://bpmn-ai-studio.pages.dev',
    headless: true,
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    trace: 'off',
  },
});
