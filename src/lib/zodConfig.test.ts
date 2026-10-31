import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import './zodConfig';

describe('zodConfig', () => {
  it('turns zod JIT off, so the eval probe never trips the CSP', () => {
    expect(z.config().jitless).toBe(true);
  });

  it('is the first import of main.tsx, before any module that builds a schema', () => {
    const source = readFileSync(resolve(__dirname, '../main.tsx'), 'utf8');
    const firstImport = /^import\s[^;\n]*?['"]([^'"]+)['"]/m.exec(source)?.[1];
    expect(firstImport).toBe('./lib/zodConfig');
  });
});
