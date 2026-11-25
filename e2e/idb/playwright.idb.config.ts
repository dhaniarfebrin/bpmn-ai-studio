import path from 'node:path';
import { defineConfig } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '../..'); // webServer commands run from the repo root, not the config folder

// IndexedDB e2e: a build with VITE_STORAGE_IDB=1 (the flag-ON app), preview server only, no mock model.
// Run: bunx playwright test -c e2e/idb/playwright.idb.config.ts --workers=1
const port = Number(process.env.E2E_PORT || 4183);
// Empty values override .env.local: these specs test the app without the optional cloud layer.
const noCloud = { VITE_API_URL: '', VITE_FIREBASE_API_KEY: '', VITE_FIREBASE_AUTH_DOMAIN: '', VITE_FIREBASE_PROJECT_ID: '' };

export default defineConfig({
  testDir: './',
  timeout: 60_000,
  fullyParallel: true,
  workers: Number(process.env.E2E_WORKERS) || (process.env.CI ? 2 : 4),
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${port}`,
    headless: true,
    viewport: { width: 1280, height: 900 },
    trace: 'retain-on-failure',
  },
  webServer: {
    // Own outDir per port (dist/ is the release build). Never reuse: a reused server serves an old build.
    command: `bunx vite build --outDir dist-e2e/idb-${port} --emptyOutDir && bunx vite preview --outDir dist-e2e/idb-${port} --port ${port} --strictPort`,
    env: { VITE_STORAGE_IDB: '1', ...noCloud },
    cwd: root,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
