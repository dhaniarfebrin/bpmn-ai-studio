import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { setCurrentLocale } from '@/i18n';
import { panelLabelsId } from '@/i18n/panelLabels.id';
import { PanelTranslateModule, translateLabel } from './panelTranslate';

afterEach(() => setCurrentLocale('en'));

describe('translateLabel', () => {
  it('returns the Indonesian text in id', () => {
    setCurrentLocale('id');
    expect(translateLabel('General')).toBe('Umum');
    expect(translateLabel('Service Task')).toBe('Service Task');
    expect(translateLabel('Exclusive Gateway')).toBe('Gateway Eksklusif');
  });

  it('returns the template in en', () => {
    setCurrentLocale('en');
    expect(translateLabel('General')).toBe('General');
  });

  it('keeps an unknown template in either language', () => {
    setCurrentLocale('id');
    expect(translateLabel('Not a panel string')).toBe('Not a panel string');
    setCurrentLocale('en');
    expect(translateLabel('Not a panel string')).toBe('Not a panel string');
  });

  it('fills {key} replacements after the lookup, and keeps a missing one', () => {
    setCurrentLocale('id');
    expect(translateLabel('Start: {type}', { type: 'x' })).toBe('Mulai: x');
    expect(translateLabel('Start: {type}')).toBe('Mulai: {type}');
    setCurrentLocale('en');
    expect(translateLabel('Start: {type}', { type: 'x' })).toBe('Start: x');
  });

  it('is registered as the translate value', () => {
    expect(PanelTranslateModule.translate).toEqual(['value', translateLabel]);
  });
});

const PACKAGES = [
  'node_modules/bpmn-js-properties-panel/dist/index.esm.js',
  'node_modules/@bpmn-io/properties-panel/dist/index.esm.js',
];

const unescape = (raw: string) => raw.replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c));

describe('panelLabelsId coverage', () => {
  it('has an entry for every literal template the panel packages translate', () => {
    const missing: string[] = [];
    for (const file of PACKAGES) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(/translate\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g)) {
        if (match[2].includes('${')) continue;
        const template = unescape(match[2]);
        if (!(template in panelLabelsId)) missing.push(template);
      }
    }
    expect([...new Set(missing)]).toEqual([]);
  });
});
