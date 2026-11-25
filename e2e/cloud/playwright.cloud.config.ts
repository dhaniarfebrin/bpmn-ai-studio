import path from 'node:path';
import { defineConfig } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '../..'); // webServer commands run from the repo root, not the config folder

// Cloud e2e: a build in the `e2e-cloud` mode (it accepts the fake sign-in, see src/features/cloud/cloudRuntime.ts)
// against the in-memory API of e2e/mock-cloud-server.mjs. A second build without VITE_API_URL checks the no-cloud app.
// Run: bunx playwright test -c e2e/cloud/playwright.cloud.config.ts
const port = Number(process.env.E2E_CLOUD_PORT || 5373);
const noCloudPort = Number(process.env.E2E_NOCLOUD_PORT || 5374);
const apiPort = Number(process.env.MOCK_CLOUD_PORT || 8788);
const llmPort = Number(process.env.MOCK_LLM_PORT || 4321);

const build = (outDir: string, serve: number) =>
  `bunx vite build --outDir dist-e2e/${outDir} --emptyOutDir && bunx vite preview --outDir dist-e2e/${outDir} --port ${serve} --strictPort`;

export default defineConfig({
  testDir: '.',
  timeout: 60_000,
  fullyParallel: true,
  workers: Number(process.env.E2E_WORKERS) || 2,
  retries: 0,
  reporter: [['list']],
  use: { headless: true, viewport: { width: 1280, height: 900 }, trace: 'retain-on-failure' },
  projects: [
    { name: 'cloud', testMatch: /^(?!.*no-cloud).*\.spec\.ts$/, use: { baseURL: `http://localhost:${port}` } },
    { name: 'no-cloud', testMatch: /no-cloud\.spec\.ts$/, use: { baseURL: `http://localhost:${noCloudPort}` } },
  ],
  webServer: [
    {
      command: build(`cloud-${port}`, port).replace('vite build', 'vite build --mode e2e-cloud'),
      env: {
        VITE_STORAGE_IDB: process.env.E2E_STORAGE_IDB ?? '0',
        VITE_API_URL: `http://127.0.0.1:${apiPort}`,
        VITE_FIREBASE_API_KEY: 'e2e',
        VITE_FIREBASE_AUTH_DOMAIN: 'e2e.invalid',
        VITE_FIREBASE_PROJECT_ID: 'e2e',
      },
      cwd: root,
      url: `http://localhost:${port}`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      // An empty value overrides a VITE_API_URL from .env.local: the cloud feature is off.
      command: build(`nocloud-${noCloudPort}`, noCloudPort),
      env: { VITE_STORAGE_IDB: process.env.E2E_STORAGE_IDB ?? '0', VITE_API_URL: '', VITE_FIREBASE_API_KEY: '', VITE_FIREBASE_AUTH_DOMAIN: '', VITE_FIREBASE_PROJECT_ID: '' },
      cwd: root,
      url: `http://localhost:${noCloudPort}`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      // The model behind the mock cloud's /v1/ai (managed AI).
      command: 'node e2e/mock-llm-server.mjs',
      env: { MOCK_LLM_PORT: String(llmPort) },
      cwd: root,
      url: `http://127.0.0.1:${llmPort}/health`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: 'node e2e/mock-cloud-server.mjs',
      env: { MOCK_CLOUD_PORT: String(apiPort), MOCK_LLM_PORT: String(llmPort) },
      cwd: root,
      url: `http://127.0.0.1:${apiPort}/v1/healthz`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
