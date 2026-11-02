import { describe, expect, it } from 'vitest';
import { SECTION_IDS, REQ_KINDS } from '../model';
import { aiSectionIds, PRD_SECTIONS, SRS_SECTIONS, templateSections } from './index';
import { fill, phrase, textTable } from './text';
import { TEXT_EN } from './text.en';
import { TEXT_ID } from './text.id';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('text tables', () => {
  it('have the same keys, none empty', () => {
    expect(Object.keys(TEXT_ID).sort()).toEqual(Object.keys(TEXT_EN).sort());
    for (const [k, v] of [...Object.entries(TEXT_EN), ...Object.entries(TEXT_ID)])
      expect(v.trim(), k).not.toBe('');
  });

  it('use the same {placeholders} in both languages', () => {
    for (const k of Object.keys(TEXT_EN) as (keyof typeof TEXT_EN)[])
      expect(placeholders(TEXT_ID[k]), k).toEqual(placeholders(TEXT_EN[k]));
  });

  it('have a heading for every section id and a name for every id kind', () => {
    for (const id of SECTION_IDS) expect(TEXT_EN, id).toHaveProperty(`section.${id}`);
    for (const kind of REQ_KINDS) expect(TEXT_EN, kind).toHaveProperty(`kind.${kind}`);
  });

  it('fill replaces known names and leaves unknown ones', () => {
    expect(fill('As {lane}, I can {task}.', { lane: 'HR', task: 'approve' })).toBe('As HR, I can approve.');
    expect(fill('{a} {b}', { a: 1 })).toBe('1 {b}');
    expect(fill('{constructor}')).toBe('{constructor}');
  });

  it('phrase picks the language', () => {
    expect(phrase('en', 'phrase.story', { lane: 'HR', task: 'x' })).toBe('As HR, I can x.');
    expect(phrase('id', 'phrase.story', { lane: 'HR', task: 'x' })).toBe('Sebagai HR, saya dapat x.');
    expect(textTable('id')).toBe(TEXT_ID);
  });
});

describe('templates', () => {
  for (const [name, list] of [
    ['prd', PRD_SECTIONS],
    ['srs', SRS_SECTIONS],
  ] as const)
    it(`${name}: unique known section ids, headings from the tables, info first`, () => {
      const ids = list.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const s of list) {
        expect(SECTION_IDS).toContain(s.id);
        expect(TEXT_EN).toHaveProperty(s.titleKey);
      }
      expect(ids[0]).toBe('info');
      expect(templateSections(name)).toBe(list);
    });

  it('lists the sections the model may write into', () => {
    expect(aiSectionIds('prd')).toEqual(['summary', 'goals', 'scope', 'metrics', 'assumptions']);
    expect(aiSectionIds('srs')).toEqual(['introduction', 'overall', 'nfr']);
  });
});
