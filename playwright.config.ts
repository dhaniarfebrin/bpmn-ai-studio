import { defineConfig } from '@playwright/test';

// Parallel worktrees run E2E side by side, so both servers take their port from env.
const port = Number(process.env.E2E_PORT || 4173);
const mockPort = Number(process.env.MOCK_LLM_PORT || 4321);

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${port}`,
    headless: true,
    viewport: { width: 1280, height: 900 },
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: `bun run dev -- --port ${port} --strictPort`,
      env: { VITE_FEEDBACK_URL: 'https://example.com/form' },
      url: `http://localhost:${port}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: 'node e2e/mock-llm-server.mjs',
      url: `http://127.0.0.1:${mockPort}/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
});
