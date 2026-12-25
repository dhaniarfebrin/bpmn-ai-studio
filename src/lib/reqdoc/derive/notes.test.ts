import { describe, expect, it } from 'vitest';
import { build } from '../build';
import { richLeaveInput } from '../fixtures';
import type { ReqDocInput } from '../digest';
import { emptyRegistry } from '../ids';
import type { DocLang, DocModel, DocTemplate } from '../model';
import { renderMarkdown } from '../render/markdown';
import type { NfrValues, StepNotes } from '../reqdocRecord';
import { NOTE_FIELDS } from './noteFields';
import { fillTarget, notesOf } from './notes';

const DATE = '2026-11-02';

/** The rich leave request, with the HRIS service task stripped of its system so it asks about it. */
function input(): ReqDocInput {
  const base = richLeaveInput();
  const graph = structuredClone(base.graph);
  const deduct = graph.elements.find((e) => e.id === 't_deduct')!;
  delete deduct.attributes?.system;
  return { ...base, graph };
}

const run = (
  notes?: StepNotes,
  nfrValues?: NfrValues,
  lang: DocLang = 'en',
  template: DocTemplate = 'srs',
  registry = emptyRegistry(),
  source: ReqDocInput = input()
) =>
  build(source.graph, source.forms, source.dmn, source.issues, lang, template, registry, {
    date: DATE,
    notes,
    nfrValues,
  });

const md = (doc: DocModel) => renderMarkdown(doc);
const journey = (doc: DocModel) => doc.sections.find((s) => s.id === 'journey')!;
const card = (doc: DocModel, id: string) => journey(doc).steps!.find((s) => s.elementId === id)!;
const questions = (doc: DocModel) => doc.sections.find((s) => s.id === 'questions')!;

describe('field set', () => {
  it('has a small fixed list per task type', () => {
    expect(NOTE_FIELDS['bpmn:ServiceTask']).toEqual(['input', 'output', 'onFailure', 'notes']);
    expect(NOTE_FIELDS['bpmn:SendTask']).toEqual(['channel', 'recipient', 'content']);
    expect(NOTE_FIELDS['bpmn:UserTask']).toEqual(['sla', 'assignment']);
  });
});

describe('empty notes', () => {
  it('leave the document byte-identical, in both templates and languages', () => {
    for (const template of ['prd', 'srs'] as const)
      for (const lang of ['en', 'id'] as const) {
        const plain = run(undefined, undefined, lang, template);
        expect(md(run({}, {}, lang, template).doc)).toBe(md(plain.doc));
        expect(run({ t_deduct: { input: '  ' } }, { 'nfr:security': ' ' }, lang, template).doc).toEqual(plain.doc);
      }
  });
});

describe('step notes', () => {
  it('turns a to-confirm line of the card into a fact with the same requirement id', () => {
    const before = card(run().doc, 't_reject_hr');
    const open = before.items.find((i) => i.status === 'confirm' && i.reqId?.startsWith('INT-'))!;
    expect(open).toBeDefined();
    const after = card(run({ t_reject_hr: { channel: 'SMS' } }).doc, 't_reject_hr');
    const filled = after.items.find((i) => i.reqId === open.reqId)!;
    expect(filled.status).toBe('ok');
    expect(filled.origin).toBe('user');
    expect(filled.text).toContain('SMS');
    expect(after.items.some((i) => i.reqId === open.reqId && i.status === 'confirm')).toBe(false);
  });

  it('adds one line per other filled field, on the card of the step', () => {
    const doc = run({ t_reject_hr: { channel: 'SMS', recipient: 'the employee' } }).doc;
    const lines = card(doc, 't_reject_hr').items.map((i) => i.text);
    expect(lines.some((t) => t.includes('the employee'))).toBe(true);
    expect(md(doc)).toContain('SMS');
  });

  it('writes service task and user task fields to their cards', () => {
    const doc = run({
      t_deduct: { input: 'employee id', output: 'new balance', onFailure: 'alert HR' },
      t_review: { sla: '2 working days', assignment: 'the line manager' },
    }).doc;
    const service = card(doc, 't_deduct').items.map((i) => `${i.status}:${i.text}`).join('\n');
    expect(service).toContain('employee id');
    expect(service).toContain('new balance');
    expect(service).toContain('alert HR');
    const user = card(doc, 't_review').items.map((i) => i.text).join('\n');
    expect(user).toContain('2 working days');
    expect(user).toContain('the line manager');
  });

  it('lowers the number of lines to confirm', () => {
    const open = (doc: DocModel) =>
      card(doc, 't_reject_hr').items.filter((i) => i.status === 'confirm').length;
    expect(open(run({ t_reject_hr: { channel: 'SMS' } }).doc)).toBeLessThan(open(run().doc));
  });

  it('works in Indonesian', () => {
    const doc = run({ t_reject_hr: { channel: 'SMS' } }, undefined, 'id').doc;
    expect(md(doc)).toContain('SMS');
  });

  it('ignores fields that do not belong to the type and notes of unknown elements', () => {
    const plain = run().doc;
    expect(run({ t_review: { channel: 'SMS' } as StepNotes[string] }).doc).toEqual(plain);
    expect(run({ nowhere: { sla: '1 day' } }).doc).toEqual(plain);
  });
});

describe('deleted elements', () => {
  it('drops the notes of an element that is gone and reports them', () => {
    const source = input();
    const kept = notesOf(source.graph, { t_review: { sla: '2 days' }, ghost: { sla: '1 day' } });
    expect(kept.notes).toEqual({ t_review: { sla: '2 days' } });
    expect(kept.orphans).toEqual(['ghost']);
  });

  it('keeps notes of a type that no longer has the field out of the document', () => {
    const doc = run({ ghost: { sla: 'never shown' } }).doc;
    expect(md(doc)).not.toContain('never shown');
  });
});

describe('answered questions', () => {
  const target = (r: ReturnType<typeof run>, elementId: string) =>
    questions(r.doc)
      .items.map((i) => ({ i, t: fillTarget(r.registry, i.reqId) }))
      .find((x) => x.t?.kind === 'answer' && x.t.elementId === elementId);
  const key = (r: ReturnType<typeof run>, id: string) => target(r, id)?.i;

  it('offers an answer field on the question that a note can settle', () => {
    expect(target(run(), 't_deduct')!.t).toEqual({ kind: 'answer', elementId: 't_deduct', field: 'notes' });
    expect(target(run(), 't_reject_hr')!.t).toEqual({ kind: 'answer', elementId: 't_reject_hr', field: 'channel' });
  });

  it('moves the answered question out of the open list and keeps its number retired', () => {
    const first = run();
    const asked = key(first, 't_reject_hr')!;
    const number = asked.reqId!;
    const second = run({ t_reject_hr: { channel: 'SMS' } }, undefined, 'en', 'srs', first.registry);
    expect(questions(second.doc).items.some((i) => i.reqId === number)).toBe(false);
    const answered = questions(second.doc).items.find((i) => i.text.includes(number))!;
    expect(answered.status).toBe('ok');
    expect(answered.reqId).toBeUndefined();
    expect(answered.text).toContain('SMS');
    // The number is never given to another question, even when a new one is asked later.
    const later = run({ t_reject_hr: { channel: 'SMS' } }, undefined, 'en', 'srs', second.registry);
    const numbers = questions(later.doc).items.flatMap((i) => (i.reqId ? [i.reqId] : []));
    expect(numbers).not.toContain(number);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(later.registry.issued['Q:noChannel:t_reject_hr']).toBe(Number(number.split('-')[1]));
  });

  it('counts fewer open questions after the answer', () => {
    const count = (doc: DocModel) => questions(doc).items.filter((i) => i.reqId).length;
    expect(count(run({ t_reject_hr: { channel: 'SMS' } }).doc)).toBe(count(run().doc) - 1);
  });

  it('settles the service task question with its notes field', () => {
    const done = run({ t_deduct: { notes: 'HRIS REST API' } });
    expect(key(done, 't_deduct')).toBeUndefined();
    expect(md(done.doc)).toContain('HRIS REST API');
  });
});

describe('non-functional targets', () => {
  const nfr = (r: ReturnType<typeof run>) => r.doc.sections.find((s) => s.id === 'nfr')!;
  const item = (r: ReturnType<typeof run>, key: string) =>
    nfr(r).items.find((i) => {
      const t = fillTarget(r.registry, i.reqId);
      return t?.kind === 'nfr' && t.key === key;
    })!;

  it('gives each checklist item a value field', () => {
    const r = run();
    for (const i of nfr(r).items) expect(fillTarget(r.registry, i.reqId)?.kind).toBe('nfr');
  });

  it('replaces the placeholder with the value and keeps the id', () => {
    const before = item(run(), 'nfr:performance');
    const after = item(run(undefined, { 'nfr:performance': 'under 2 s for 95% of requests' }), 'nfr:performance');
    expect(before.status).toBe('confirm');
    expect(after.status).toBe('ok');
    expect(after.origin).toBe('user');
    expect(after.reqId).toBe(before.reqId);
    expect(after.text).toContain('under 2 s for 95% of requests');
    expect(after.text).not.toContain('to confirm');
  });

  it('leaves the other items alone', () => {
    const rest = (r: ReturnType<typeof run>) => nfr(r).items.filter((i) => i.reqId !== item(r, 'nfr:performance').reqId);
    expect(rest(run(undefined, { 'nfr:performance': 'fast' }))).toEqual(rest(run()));
  });
});

describe('fillTarget: RACI', () => {
  it('finds the task of a RACI id', () => {
    const { registry, doc } = run();
    const raci = doc.sections.find((s) => s.id === 'raci')!;
    const id = raci.tables![0].rows[0].cells[0];
    const target = fillTarget(registry, id);
    expect(target).toEqual({ kind: 'raci', elementId: raci.tables![0].rows[0].refs![0] });
  });
});
