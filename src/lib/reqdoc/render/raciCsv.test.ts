import { describe, expect, it } from 'vitest';
import type { DocModel } from '../model';
import { hasRaciRows, renderRaciCsv } from './raciCsv';

const doc = (head: string[], rows: string[][]): DocModel =>
  ({
    template: 'srs',
    lang: 'en',
    meta: {},
    sections: [
      {
        id: 'raci',
        titleKey: 'section.raci',
        kind: 'derived',
        enabled: false,
        items: [],
        hash: 'h',
        tables: [{ after: 0, head, rows: rows.map((cells) => ({ cells, status: 'ok' as const })) }],
      },
    ],
  }) as unknown as DocModel;

describe('renderRaciCsv', () => {
  it('starts with a BOM and uses CRLF', () => {
    const csv = renderRaciCsv(doc(['ID', 'Task'], [['RACI-01', 'Do it']]));
    expect(csv).toBe('﻿ID,Task\r\nRACI-01,Do it\r\n');
  });

  it('quotes commas, quotes and line breaks', () => {
    const csv = renderRaciCsv(doc(['A'], [['a,b'], ['say "hi"'], ['x\ny']]));
    expect(csv).toContain('"a,b"');
    expect(csv).toContain('"say ""hi"""');
    expect(csv).toContain('"x\ny"');
  });

  it('guards cells that start with a formula character', () => {
    const csv = renderRaciCsv(doc(['A'], [['=SUM(A1)'], ['+1'], ['-1'], ['@x'], ['ok']]));
    expect(csv).toContain("\r\n'=SUM(A1)\r\n");
    expect(csv).toContain("'+1");
    expect(csv).toContain("'-1");
    expect(csv).toContain("'@x");
    expect(csv).toContain('\r\nok\r\n');
  });

  it('returns nothing when there are no rows', () => {
    const empty = doc(['A'], []);
    expect(renderRaciCsv(empty)).toBe('');
    expect(hasRaciRows(empty)).toBe(false);
  });
});
