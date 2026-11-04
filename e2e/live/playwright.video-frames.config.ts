import { defineConfig } from '@playwright/test';

// Throwaway harness: single frames of the video renderer to PNG. Uses the Vite dev server so the page can import src modules.
export default defineConfig({
  testDir: '.',
  testMatch: /video-frames\.spec\.ts/,
  outputDir: '/private/tmp/claude-505/pw-video-frames',
  timeout: 120_000,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5320', headless: true },
  webServer: { command: 'bun run dev -- --port 5320 --strictPort', url: 'http://localhost:5320', reuseExistingServer: true, timeout: 120_000 },
});
