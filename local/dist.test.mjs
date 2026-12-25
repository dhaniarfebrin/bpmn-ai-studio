// The built app must carry no value of the cloud variables from .env.local (empty by design in
// build:local). Only variable names are ever reported, never values. Skips before a build.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const dist = fileURLToPath(new URL('./dist', import.meta.url));
const envFile = fileURLToPath(new URL('../.env.local', import.meta.url));
const skip = !existsSync(dist) ? 'local/dist is not built' : !existsSync(envFile) ? 'no .env.local' : false;

test('the local build contains no cloud value from .env.local', { skip }, async () => {
  const env = parseEnv(await readFile(envFile, 'utf8'));
  const names = Object.keys(env).filter((name) => /^VITE_(API_URL|FIREBASE_)/.test(name) && env[name]);
  const leaked = new Set();
  for (const entry of await readdir(dist, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const content = await readFile(`${entry.parentPath}/${entry.name}`);
    for (const name of names) if (content.includes(env[name])) leaked.add(name);
  }
  assert.deepEqual([...leaked], []);
});
