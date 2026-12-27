// The saved ChatGPT sign-in: one JSON file, owner-only, written atomically.
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function defaultDataDir(env = process.env) {
  return env.BPMN_STUDIO_DATA || join(homedir(), '.config', 'bpmn-ai-studio');
}

export function createStore(dataDir = defaultDataDir()) {
  const file = join(dataDir, 'chatgpt.json');

  async function load() {
    let text;
    try {
      text = await readFile(file, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return {};
      throw error;
    }
    try {
      const value = JSON.parse(text);
      return value && typeof value === 'object' ? value : {};
    } catch {
      return {}; // a damaged file means signed out; the next sign-in replaces it
    }
  }

  async function save(record) {
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    await chmod(dataDir, 0o700);
    const temp = `${file}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, JSON.stringify(record, null, 2), { mode: 0o600, flag: 'wx' });
      await rename(temp, file);
    } finally {
      await rm(temp, { force: true });
    }
  }

  return { file, load, save };
}
