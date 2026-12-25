import { describe, expect, it } from 'vitest';
import { build } from '../build';
import { composeDoc, withRaci, withoutRaci } from '../compose';
import { templateInput } from '../fixtures';
import { emptyRegistry } from '../ids';
import type { DocModel } from '../model';
import { renderMarkdown } from '../render/markdown';
import { emptyReqdoc, type RaciFills } from '../reqdocRecord';
import { accountableNames, deriveRaci } from './raci';

const run = (raci?: RaciFills, template: 'prd' | 'srs' = 'srs', registry = emptyRegistry()) => {
  const i = templateInput('leave-request', 'en');
  return build(i.graph, i.forms, i.dmn, i.issues, 'en', template, registry, {
    date: '2026-11-02',
    raci,
  });
};
const section = (doc: DocModel) => doc.sections.find((s) => s.id === 'raci')!;

describe('RACI matrix', () => {
  it('lists one row per task with the lane as Responsible and A/C/I empty', () => {
    const { doc } = run();
    const table = section(doc).tables![0];
    expect(table.head).toEqual(['ID', 'Task', 'Responsible', 'Accountable', 'Consulted', 'Informed']);
    expect(table.code).toEqual([0]);
    expect(table.rows.map((r) => r.cells.slice(0, 3))).toEqual([
      ['RACI-01', 'Fill in leave form', 'Employee'],
      ['RACI-02', 'Review request', 'Manager'],
      ['RACI-03', 'Notify employee: rejected', 'Manager'],
      ['RACI-04', 'Approve long leave', 'HR'],
      ['RACI-05', 'Deduct leave balance in HRIS', 'HR'],
      ['RACI-06', 'Confirm leave to employee', 'HR'],
      ['RACI-07', 'Notify employee: rejected by HR', 'HR'],
    ]);
    expect(new Set(table.rows.map((r) => r.cells[2]))).toEqual(new Set(['Employee', 'Manager', 'HR']));
    expect(table.rows.every((r) => r.cells.slice(3).every((c) => c === ''))).toBe(true);
  });

  it('keeps the ids across two builds and does not move the NFR ids', () => {
    const first = run();
    const second = run(undefined, 'srs', first.registry);
    expect(section(second.doc).tables![0].rows.map((r) => r.cells[0])).toEqual(
      section(first.doc).tables![0].rows.map((r) => r.cells[0])
    );
    const nfr = (d: DocModel) => d.sections.find((s) => s.id === 'nfr')!.items.map((i) => i.reqId);
    expect(nfr(second.doc)).toEqual(nfr(first.doc));
    expect(first.registry.issued['RACI:t_form']).toBe(1);
  });

  it('shows the fills in the cells', () => {
    const { doc } = run({ t_form: { a: 'Manager', c: 'HR', i: 'Employee' } });
    expect(section(doc).tables![0].rows[0].cells).toEqual([
      'RACI-01',
      'Fill in leave form',
      'Employee',
      'Manager',
      'HR',
      'Employee',
    ]);
    expect(section(doc).tables![0].rows[0].status).toBe('ok');
  });

  it('warns about a task without Accountable, once per task, only in the raci section', () => {
    const { doc } = run();
    const s = section(doc);
    expect(s.items).toHaveLength(7);
    expect(s.items.every((i) => i.status === 'confirm' && i.refs.length === 1)).toBe(true);
    expect(s.items[0].text).toContain('no Accountable');
    expect(s.tables![0].rows.every((r) => r.status === 'confirm')).toBe(true);
    const others = doc.sections.filter((x) => x.id !== 'raci' && x.id !== 'questions');
    expect(others.some((x) => x.items.some((i) => i.text.includes('Accountable')))).toBe(false);
  });

  it('warns when more than one Accountable is named, not for a single one', () => {
    const { doc } = run({ t_form: { a: 'Manager, HR' }, t_review: { a: 'Manager' } });
    const s = section(doc);
    const many = s.items.filter((i) => i.text.includes('more than one'));
    expect(many).toHaveLength(1);
    expect(many[0].refs).toEqual(['t_form']);
    expect(s.items.some((i) => i.refs[0] === 't_review')).toBe(false);
    const rows = s.tables![0].rows;
    expect(rows[0].status).toBe('confirm');
    expect(rows[1].status).toBe('ok');
  });

  it('counts names split on , ; / and new lines (a slash inside one name counts as two)', () => {
    expect(accountableNames('A, B;C/D\nE')).toHaveLength(5);
    expect(accountableNames('  ')).toEqual([]);
    expect(accountableNames('HR/Finance')).toEqual(['HR', 'Finance']);
  });

  it('gives an empty Responsible to a task without lane, and no table without tasks', () => {
    const step = { id: 't1', name: 'Do it', type: 'bpmn:UserTask' };
    const one = deriveRaci('en', [step], undefined, emptyRegistry());
    expect(one.table!.rows[0].cells[2]).toBe('');
    const none = deriveRaci('en', [{ id: 'g1', name: '', type: 'bpmn:ExclusiveGateway' }], undefined, emptyRegistry());
    expect(none.table).toBeUndefined();
    expect(none.items).toEqual([]);
  });

  it('is on in the SRS, off in the PRD, and the PRD prints no RACI', () => {
    expect(section(run().doc).enabled).toBe(true);
    const prd = run(undefined, 'prd').doc;
    expect(section(prd).enabled).toBe(false);
    expect(renderMarkdown(prd)).not.toContain('RACI');
  });

  it('appears last in the SRS Markdown as a table', () => {
    const md = renderMarkdown(run({ t_form: { a: 'Manager' } }).doc);
    expect(md).toContain('Responsibility matrix (RACI)');
    expect(md).toContain('| Accountable |');
    expect(md).toContain('`RACI-01`');
    expect(md.indexOf('Responsibility matrix')).toBeGreaterThan(md.indexOf('Diagram'));
  });

  it('changes only its own section hash when filled', () => {
    const hashes = (d: DocModel) => Object.fromEntries(d.sections.map((s) => [s.id, s.hash]));
    const a = hashes(run().doc);
    const b = hashes(run({ t_form: { a: 'Manager' } }).doc);
    const changed = Object.keys(a).filter((k) => a[k] !== b[k]);
    expect(changed).toEqual(['raci']);
  });
});

describe('RACI state', () => {
  it('stores, trims, removes and drops orphans', () => {
    let s = withRaci(emptyReqdoc(), 'T1', 'a', ' Boss ');
    expect(s.raci).toEqual({ T1: { a: 'Boss' } });
    s = withRaci(s, 'T1', 'c', 'HR');
    s = withRaci(s, 'T1', 'a', '  ');
    expect(s.raci).toEqual({ T1: { c: 'HR' } });
    expect(withoutRaci(s, ['T1']).raci).toBeUndefined();
    expect(withoutRaci(s, ['other'])).toBe(s);
    expect(withRaci(s, 'T1', 'i', 'x'.repeat(20_001))).toBe(s);
  });

  it('composeDoc keeps the table', () => {
    const doc = composeDoc(run().doc, emptyReqdoc());
    expect(section(doc).tables).toHaveLength(1);
  });
});
