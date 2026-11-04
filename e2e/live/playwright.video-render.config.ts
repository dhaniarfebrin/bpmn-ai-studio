import { defineConfig } from '@playwright/test';

// Throwaway: renders real videos in real Chrome and in Firefox, saves them for ffprobe and frame extraction.
export default defineConfig({
  testDir: '.',
  testMatch: /video-render\.spec\.ts/,
  outputDir: '/private/tmp/claude-505/pw-video-render',
  timeout: 300_000,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5321', headless: true },
  projects: [
    { name: 'chrome', use: { channel: 'chrome' } },
    { name: 'firefox', use: { browserName: 'firefox' } },
  ],
  webServer: { command: 'bun run dev -- --port 5321 --strictPort', url: 'http://localhost:5321', reuseExistingServer: true, timeout: 120_000 },
});
