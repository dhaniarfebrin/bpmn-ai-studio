import { strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { build } from './build';
import { richLeaveInput } from './fixtures';
import type { DocLang, DocModel, DocTemplate } from './model';
import { buildSpecPack, packSlug } from './specPack';

const DATE = '2026-11-02';
const BPMN = '<?xml version="1.0"?><definitions id="d"/>';
const FORMS = { 'forms/Form_task.form': '{"id":"Form_task"}\n' };

function doc(lang: DocLang, template: DocTemplate = 'srs'): DocModel {
  const input = richLeaveInput();
  return build(input.graph, input.forms, input.dmn, input.issues, lang, template, undefined, {
    date: DATE,
  }).doc;
}

const pack = (lang: DocLang) => buildSpecPack(doc(lang), { bpmn: BPMN, forms: FORMS });
const text = (files: Record<string, Uint8Array>, path: string) => strFromU8(files[path]);

describe('buildSpecPack', () => {
  for (const lang of ['en', 'id'] as const) {
    describe(lang, () => {
      const files = pack(lang);
      const paths = Object.keys(files);
      const steps = paths.filter((p) => p.startsWith('steps/'));

      it('has the fixed files, one step file per journey card and the forms', () => {
        for (const fixed of [
          'README.md',
          'AGENTS.snippet.md',
          'spec.json',
          'process.bpmn',
          'open-questions.md',
          'forms/Form_task.form',
        ])
          expect(paths).toContain(fixed);
        expect(paths.some((p) => /^acceptance\/.+\.feature$/.test(p))).toBe(true);
        const journey = doc(lang).sections.find((s) => s.id === 'journey')!;
        expect(steps).toHaveLength(journey.steps!.length);
        expect(text(files, 'process.bpmn')).toBe(BPMN);
      });

      it('numbers and names the step files uniquely and stably', () => {
        expect(new Set(steps).size).toBe(steps.length);
        expect(steps.every((p) => /^steps\/\d{2,}-[a-z0-9-]+\.md$/.test(p))).toBe(true);
        expect(Object.keys(pack(lang)).sort()).toEqual(paths.slice().sort());
      });

      it('keeps every requirement id of steps/ in spec.json', () => {
        const spec = text(files, 'spec.json');
        expect(JSON.parse(spec).schemaVersion).toBe(1);
        const ids = steps.flatMap((p) => text(files, p).match(/\b(?:FR|UI|INT|BR|EXC|AC|Q)-\d+\b/g) ?? []);
        expect(ids.length).toBeGreaterThan(5);
        for (const id of ids) expect(spec).toContain(`"${id}`);
      });

      it('keeps the [?] mark and lists the steps in the README', () => {
        expect(steps.some((p) => text(files, p).includes('[?]'))).toBe(true);
        expect(text(files, 'AGENTS.snippet.md')).toContain('[?]');
        const readme = text(files, 'README.md');
        for (const p of steps) expect(readme).toContain(p);
      });

      it('writes Gherkin that parses', () => {
        const feature = text(files, paths.find((p) => p.endsWith('.feature'))!);
        const lines = feature.split('\n').map((l) => l.trim());
        const keywords =
          lang === 'en' ? ['Given', 'When', 'Then', 'And'] : ['Diketahui', 'Ketika', 'Maka', 'Dan'];
        expect(lines.some((l) => /^(Feature|Fitur): ./.test(l))).toBe(true);
        const scenarios = lines.filter((l) => /^(Scenario|Skenario): AC-\d+/.test(l));
        expect(scenarios.length).toBeGreaterThan(1);
        const body = lines.filter(
          (l) => l && !l.startsWith('#') && !l.startsWith('@') && !/^(Feature|Fitur|Scenario|Skenario):/.test(l)
        );
        expect(body.length).toBeGreaterThan(scenarios.length * 2);
        for (const l of body) expect(keywords.some((k) => l.startsWith(`${k} `))).toBe(true);
        if (lang === 'id') expect(feature.startsWith('# language: id\n')).toBe(true);
      });

      it('lists the open questions with their ids', () => {
        const questions = doc(lang).sections.find((s) => s.id === 'questions')!;
        const ids = questions.items.map((i) => i.reqId).filter(Boolean);
        const out = text(files, 'open-questions.md');
        for (const id of ids) expect(out).toContain(id);
      });
    });
  }

  it('matches the golden file of a user task card', async () => {
    const files = pack('en');
    const path = Object.keys(files).find(
      (p) => p.startsWith('steps/') && text(files, p).includes('type: "user task"')
    )!;
    expect(path).toBeTruthy();
    await expect(text(files, path)).toMatchFileSnapshot('./__snapshots__/specpack-step-leave-rich-en.md');
  });

  it('refuses a PRD', () => {
    expect(() => buildSpecPack(doc('en', 'prd'), { bpmn: BPMN, forms: {} })).toThrow(/SRS/);
  });
});

describe('packSlug', () => {
  it('makes ASCII words and falls back when nothing is left', () => {
    expect(packSlug('Fill in leave form!', 'x')).toBe('fill-in-leave-form');
    expect(packSlug('Périksa Cuti', 'x')).toBe('periksa-cuti');
    expect(packSlug('日本語', 'step')).toBe('step');
  });
});
