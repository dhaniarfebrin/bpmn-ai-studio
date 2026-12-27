import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const dir = join(process.cwd(), 'src', 'lib');
const files = readdirSync(dir)
  .filter((name) => name.endsWith('.selfcheck.ts'))
  .sort();

if (files.length === 0) {
  console.error('No selfcheck files found in src/lib');
  process.exit(1);
}

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
// vite.config.ts defines these at build time; tsx runs without it.
const defines = "data:text/javascript,globalThis.__APP_VERSION__='selfcheck';globalThis.__APP_COMMIT__='selfcheck'";
let failed = 0;

for (const file of files) {
  const result = spawnSync(npx, ['tsx', '--import', defines, join(dir, file)], {
    stdio: 'inherit',
    shell: false,
  });
  if (result.status !== 0) {
    console.error(`FAIL ${file}`);
    failed += 1;
  }
}

if (failed > 0) {
  console.error(`${failed} selfcheck file(s) failed`);
  process.exit(1);
}

console.log(`${files.length} selfcheck files passed`);
