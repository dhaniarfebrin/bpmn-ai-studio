import { defineConfig } from '@playwright/test';

// Keyless production smoke against the deployed site: no webServer, no LLM, no key.
// Run: bunx playwright test -c e2e/live/playwright.keyless.config.ts   (LIVE_URL overrides the site)
import os from 'node:os';
import path from 'node:path';

export default defineConfig({
  testDir: '.',
  testMatch: /prod-smoke-keyless\.spec\.ts/,
  outputDir: path.join(os.tmpdir(), 'bpmn-keyless-smoke'),
  timeout: 180_000,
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
