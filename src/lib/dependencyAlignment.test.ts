// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../../node_modules');

// Versions of every installed copy of a package, nested ones included.
function copies(pkg: string, dir = ROOT, found: string[] = []): string[] {
  if (!existsSync(dir)) return found;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.name.startsWith('@')) {
      copies(pkg, full, found);
      continue;
    }
    const name = path.relative(ROOT, full).split(path.sep).slice(-(pkg.startsWith('@') ? 2 : 1)).join('/');
    if (name === pkg && existsSync(path.join(full, 'package.json'))) {
      found.push(JSON.parse(readFileSync(path.join(full, 'package.json'), 'utf8')).version);
    }
    copies(pkg, path.join(full, 'node_modules'), found);
  }
  return found;
}

// Two copies of diagram-js or of the CodeMirror core packages break the canvas and the FEEL
// editors (instanceof checks, "Unrecognized extension value in extension set"). The overrides in
// package.json pin one copy; a lockfile change that brings a second one fails here.
describe('dependency alignment', () => {
  it('has exactly one diagram-js', () => {
    expect(copies('diagram-js')).toHaveLength(1);
  });

  it('has exactly one of each CodeMirror core package', () => {
    for (const pkg of [
      '@codemirror/state',
      '@codemirror/view',
      '@codemirror/language',
      '@codemirror/lint',
      '@codemirror/autocomplete',
      '@codemirror/commands',
    ]) {
      expect(copies(pkg), pkg).toHaveLength(1);
    }
  });
});
