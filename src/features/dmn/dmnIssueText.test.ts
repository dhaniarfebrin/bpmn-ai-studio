import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDmn } from '@/lib/dmn/dmnModdle';
import { validateDmn, validateDmnXml, type DmnIssue } from '@/lib/dmn/dmnValidate';
import { readFixture } from '@/lib/dmn/testUtils';
import { en } from '@/i18n/en';
import { id } from '@/i18n/id';
import { withLocale } from '@/i18n';
import { dmnIssueText } from './dmnIssueText';

// Codes whose text comes from the parser or the file: shown as written.
const RAW = new Set(['parse-error', 'moddle-warning']);

const source = readFileSync(path.resolve(__dirname, '../../lib/dmn/dmnValidate.ts'), 'utf8');
const codes = [...new Set([...source.matchAll(/code: '([a-z0-9-]+)'/g)].map((m) => m[1]!))].filter((code) => !RAW.has(code));

const issue = (over: Partial<DmnIssue>): DmnIssue => ({ severity: 'error', code: 'x', ids: [], text: 'English', ...over });

describe('dmnIssueText', () => {
  it('has a sentence in both languages for every code the validation can raise', () => {
    expect(codes.length).toBeGreaterThanOrEqual(11);
    for (const code of [...codes, 'feel-syntax', 'feel-lint']) {
      const sample = issue({
        code,
        params: { id: 'a', n: 2, name: 'Risk', href: 'b', rule: 'Rule_1', inputEntries: 1, outputEntries: 1, inputs: 2, outputs: 1, policy: 'PRIORITY', language: 'js', on: 'x', body: 'Context', place: 'inputCell', subject: 'Risk', label: 'Age', message: 'm', cell: '> x', at: '' },
      });
      for (const locale of ['en', 'id'] as const) {
        const text = withLocale(locale, () => dmnIssueText(sample));
        expect(text, `${code} ${locale}`).not.toBe('English');
        expect(text, `${code} ${locale}`).not.toMatch(/\{\w+\}/);
      }
    }
  });

  it('writes the Indonesian sentence for a real issue and keeps the English text for the file in the English UI', async () => {
    const { definitions } = await parseDmn(readFixture('dmn/c7.dmn'), 'c7');
    const warning = validateDmn(definitions, 'c7').find((i) => i.code === 'c7-history-ttl-missing');
    expect(warning).toBeDefined();
    expect(withLocale('id', () => dmnIssueText(warning!))).toContain('batas waktu riwayat');
    expect(withLocale('en', () => dmnIssueText(warning!))).toContain('no history time to live');
    const bad = await validateDmnXml(
      readFixture('dmn/c7.dmn').replace('<text>&lt; 31</text>', '<text>&lt; </text>'),
      'c7',
    );
    const feel = bad.find((i) => i.code === 'feel-syntax');
    expect(feel?.params?.cell).toBe('<');
    const idText = withLocale('id', () => dmnIssueText(feel!));
    expect(idText).toContain('sel input');
    expect(idText).toContain('"<"');
    expect(withLocale('en', () => dmnIssueText(feel!))).toContain('input cell');
  });

  it('writes the ranking warning in Indonesian from a real issue', async () => {
    const xml = readFixture('dmn/c7.dmn').replace('<decisionTable id="DecisionTable_risk" hitPolicy="FIRST">', '<decisionTable id="DecisionTable_risk" hitPolicy="PRIORITY">');
    const ranking = (await validateDmnXml(xml, 'c8')).find((i) => i.code === 'hit-policy-no-output-values');
    expect(ranking?.params?.policy).toBe('PRIORITY');
    expect(withLocale('id', () => dmnIssueText(ranking!))).toContain('tidak ada output yang mencantumkan nilainya');
    expect(withLocale('en', () => dmnIssueText(ranking!))).toContain('no output lists its values in rank order');
  });

  it('falls back to the English text without values, or for a code without a sentence', () => {
    expect(dmnIssueText(issue({ code: 'dangling-reference' }))).toBe('English');
    expect(dmnIssueText(issue({ code: 'moddle-warning', params: { a: 'b' } }))).toBe('English');
  });

  it('keeps the two dictionaries in step for the new keys', () => {
    const keys = Object.keys(en).filter((key) => key.startsWith('dmn.v.'));
    expect(keys.length).toBeGreaterThanOrEqual(18);
    for (const key of keys) expect(id[key as keyof typeof id], key).toBeTruthy();
  });
});
