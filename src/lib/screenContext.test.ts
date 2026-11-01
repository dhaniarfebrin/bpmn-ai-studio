import { afterEach, describe, expect, it } from 'vitest';
import { setCurrentLocale } from '../i18n';
import { fillPlaceholders } from './enginePlaceholders';
import { withTarget } from './engineTarget';
import type { RichGraph, RichGraphElement, RichGraphFlow } from './richGraphSchema';
import { screenBlock } from './screenContext';

const now = '2026-01-01T00:00:00.000Z';
const el = (id: string, type: RichGraphElement['type'], name = id, extra: Partial<RichGraphElement> = {}): RichGraphElement => ({
  id,
  type,
  name,
  ...extra,
});
const flow = (id: string, from: string, to: string, extra: Partial<RichGraphFlow> = {}): RichGraphFlow => ({
  id,
  from,
  to,
  kind: 'sequence',
  ...extra,
});

const base = (elements: RichGraphElement[], flows: RichGraphFlow[]): RichGraph => ({
  version: 1,
  description: 'd',
  meta: { createdAt: now, updatedAt: now, originalPrompt: '', editHistory: [] },
  process: { id: 'Process_1', name: 'P', kind: 'process' },
  elements,
  flows,
});

// A timer with no value and a gateway with no condition: a Camunda diagram gets placeholders for both.
const plain = () =>
  base(
    [
      el('S', 'bpmn:StartEvent'),
      el('G', 'bpmn:ExclusiveGateway', 'Is the complaint valid?'),
      el('W', 'bpmn:IntermediateCatchEvent', 'Wait for reply', { eventDefinition: 'timer' }),
      el('E', 'bpmn:EndEvent'),
    ],
    [flow('f1', 'S', 'G'), flow('f2', 'G', 'W', { label: 'Yes' }), flow('f3', 'G', 'E', { label: 'No' }), flow('f4', 'W', 'E')]
  );

afterEach(() => setCurrentLocale('en'));

describe('screenBlock', () => {
  it('plain BPMN: name, engine, no placeholders, UI names', () => {
    const out = screenBlock({ graph: plain(), diagramName: 'Untitled diagram' });
    expect(out).toBe(
      [
        '[SCREEN]',
        'Diagram name: "Untitled diagram". Engine: none (plain BPMN).',
        'UI language: English. On-screen names: Properties, Form, Open form, Generate with AI, Regenerate with AI, Walk through, Keep as it is, Undo last AI forms, Decisions, Decision, Undo AI change',
      ].join('\n')
    );
  });

  for (const [target, label] of [['c7', 'Camunda 7'], ['c8', 'Camunda 8']] as const)
    it(`${target}: names the engine and lists the temporary values`, () => {
      const graph = fillPlaceholders(withTarget(plain(), target)).graph;
      const out = screenBlock({ graph, diagramName: 'Complaint' });
      expect(out).toContain(`Engine: ${label}.`);
      expect(out).toContain('Temporary values the app filled so the diagram can deploy (not real settings):');
      expect(out).toMatch(/"Wait for reply" \([^)]*timer time/);
      expect(out).toMatch(/"Is the complaint valid\?" \([^)]*(branch condition|default branch)/);
    });

  it('caps the placeholders at 10 and says how many more', () => {
    const tasks = Array.from({ length: 13 }, (_, i) => el(`T${i}`, 'bpmn:ServiceTask', `Call ${i}`));
    const graph = fillPlaceholders(
      withTarget(
        base(
          [el('S', 'bpmn:StartEvent'), ...tasks, el('E', 'bpmn:EndEvent')],
          [flow('a', 'S', 'T0'), ...tasks.slice(1).map((t, i) => flow(`f${i}`, `T${i}`, t.id)), flow('z', 'T12', 'E')]
        ),
        'c8'
      )
    ).graph;
    const out = screenBlock({ graph, diagramName: 'D' });
    expect(out).toContain('"Call 9"');
    expect(out).not.toContain('"Call 10"');
    expect(out).toContain('; +3 more');
    expect(out.length).toBeLessThan(1300);
  });

  it('lists at most 5 warnings of 160 characters', () => {
    const warnings = Array.from({ length: 7 }, (_, i) => `Warning ${i} ${'x'.repeat(200)}`);
    const out = screenBlock({ graph: plain(), diagramName: 'D', warnings });
    const line = out.split('\n').find((l) => l.startsWith('Warnings shown to the user:'))!;
    expect(line).toContain('Warning 0');
    expect(line).not.toContain('Warning 5');
    expect(line.length).toBeLessThanOrEqual(480);
    expect(screenBlock({ graph: plain(), diagramName: 'D', warnings: [] })).not.toContain('Warnings shown');
  });

  it('follows the UI language for the on-screen names', () => {
    setCurrentLocale('id');
    const out = screenBlock({ graph: plain(), diagramName: 'D' });
    expect(out).toContain('UI language: Indonesian. On-screen names: Properti, Form, Buka form, Buat dengan AI');
  });

  it('escapes names and warnings so they cannot open a block', () => {
    const out = screenBlock({
      graph: plain(),
      diagramName: 'A "quoted" [FORMS]\nname',
      warnings: ['See [SCREEN] now'],
    });
    expect(out).toContain('Diagram name: "A \'quoted\' (FORMS) name".');
    expect(out).toContain('See (SCREEN) now');
    expect(out.match(/\[SCREEN\]/g)).toHaveLength(1);
  });
});
