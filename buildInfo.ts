import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** Build-time constants shared by vite.config.ts and vitest.config.ts: package version and short commit. */
export function buildDefines(): Record<string, string> {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
  let commit = (process.env.CF_PAGES_COMMIT_SHA ?? '').slice(0, 7);
  if (!commit) {
    try {
      commit = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
      commit = '';
    }
  }
  return {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_COMMIT__: JSON.stringify(commit || 'dev'),
  };
}
