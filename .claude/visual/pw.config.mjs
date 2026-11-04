import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: '/Users/dhaniarfebrin/Documents/Development/personal/bpmn-ai-studio/.claude/visual',
  testMatch: /shot\.spec\.mjs/,
  timeout: 60000, workers: 1, reporter: [['list']],
  use: { baseURL: 'http://localhost:4190', headless: true },
  webServer: [{ command: 'bun run dev -- --port 4190 --strictPort', cwd: '/Users/dhaniarfebrin/Documents/Development/personal/bpmn-ai-studio', url: 'http://localhost:4190', reuseExistingServer: false, timeout: 120000 }],
});
