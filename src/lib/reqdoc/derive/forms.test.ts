import { describe, expect, it } from 'vitest';
import { contextHash, buildFormContext } from '../../forms/formContext';
import { createFormSpec, type FormSpec } from '../../forms/formSpec';
import { field } from '../../forms/testUtils';
import type { RichGraph, RichGraphElement, RichGraphFlow } from '../../richGraphSchema';
import { deriveForms } from './forms';
import { FORMS_TEXT } from './forms.text';

function graph(): RichGraph {
  const user = (id: string, name: string, laneId?: string): RichGraphElement => ({
    id,
    type: 'bpmn:UserTask',
    name,
    laneId,
  });
  const flow = (from: string, to: string): RichGraphFlow => ({
    id: `${from}_${to}`,
    from,
    to,
    kind: 'sequence',
  });
  return {
    version: 1,
    description: 'Leave',
    meta: {
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      originalPrompt: '',
      editHistory: [],
    },
    process: { id: 'p', name: 'Leave', kind: 'process' },
    lanes: [
      { id: 'l1', name: 'Employee', order: 0 },
      { id: 'l2', name: 'Manager', order: 1 },
    ],
    elements: [
      { id: 's', type: 'bpmn:StartEvent', name: 'Start' },
      user('t_apply', 'Submit leave request', 'l1'),
      user('t_review', 'Review request', 'l2'),
      user('t_hr', 'Record in HR', 'l2'),
      { id: 'e', type: 'bpmn:EndEvent', name: 'End' },
    ],
    flows: [
      flow('s', 't_apply'),
      flow('t_apply', 't_review'),
      flow('t_review', 't_hr'),
      flow('t_hr', 'e'),
    ],
  };
}

function forms(): Record<string, FormSpec> {
  return {
    t_apply: createFormSpec('t_apply', {
      title: 'Leave request',
      description: 'Tell us when you will be away.',
      fields: [
        field('employeeName', {
          label: 'Employee name',
          required: true,
          rules: { minLength: 2, maxLength: 80 },
        }),
        field('leaveType', {
          kind: 'select',
          label: 'Leave type',
          required: true,
          options: [
            { value: 'annual', label: 'Annual' },
            { value: 'sick', label: 'Sick' },
          ],
        }),
        field('startDate', {
          kind: 'date',
          label: 'Start date',
          required: true,
          rules: { dateMin: 'today+1' },
        }),
        field('days', {
          kind: 'number',
          label: 'Days',
          required: true,
          rules: { min: 1, max: 30, decimals: 0 },
        }),
        field('intro', { kind: 'section', label: 'Extra' }),
        field('note', { kind: 'info', label: '', text: 'Be kind' }),
        field('reason', {
          kind: 'textarea',
          label: 'Reason',
          showIf: { field: 'leaveType', op: 'eq', value: 'sick' },
        }),
        field('certificate', {
          kind: 'file',
          label: 'Doctor note',
          rules: { accept: ['pdf', 'image'], maxSizeMb: 5 },
          showIf: { field: 'leaveType', op: 'in', value: ['sick'] },
        }),
      ],
    }),
    t_review: createFormSpec('t_review', {
      fields: [
        field('employeeName', { kind: 'display', label: 'Employee name', sourceTaskId: 't_apply' }),
        field('ghost', { kind: 'display', label: 'Ghost value' }),
        field('decision', {
          kind: 'radio',
          label: 'Decision',
          required: true,
          options: [
            { value: 'approve', label: 'Approve' },
            { value: 'reject', label: 'Reject' },
          ],
        }),
      ],
      meta: { contextHash: 'old' },
    }),
    t_hr: createFormSpec('t_hr', {
      fields: [field('days', { kind: 'text', label: 'Days (text)' })],
    }),
  };
}

const derive = (f = forms(), g = graph(), lang: 'en' | 'id' = 'en') =>
  deriveForms({ graph: g, forms: f, lang });

describe('data dictionary', () => {
  const { data } = derive();
  const byId = (id: string) => data.items.find((i) => i.reqId === id)!;

  it('lists one DATA item per variable key, in the order steps first use them', () => {
    expect(data.items.map((i) => i.reqId)).toEqual([
      'DATA-01',
      'DATA-02',
      'DATA-03',
      'DATA-04',
      'DATA-05',
      'DATA-06',
      'DATA-07',
      'DATA-08',
    ]);
    expect(data.items.map((i) => i.refs[0])).toEqual([
      'employeeName',
      'leaveType',
      'startDate',
      'days',
      'reason',
      'certificate',
      'ghost',
      'decision',
    ]);
  });

  it('gives type, need, collector, validation and where a copy is shown', () => {
    expect(byId('DATA-01').text).toBe(
      'Employee name (employeeName): Text, required. Collected in: Submit leave request. ' +
        'Validation: at least 2 characters; at most 80 characters. ' +
        'Shown in: Review request (value from Submit leave request).'
    );
    expect(byId('DATA-01').status).toBe('ok');
    expect(byId('DATA-02').text).toContain('One choice from a list, required');
    expect(byId('DATA-02').text).toContain('Options: Annual, Sick.');
    expect(byId('DATA-03').text).toContain('Validation: not before tomorrow.');
    expect(byId('DATA-06').text).toContain(
      'Validation: accepted files: pdf, image; at most 5 MB per file.'
    );
    expect(byId('DATA-06').text).toContain('File, optional');
  });

  it('marks a value that nobody collects, or whose steps disagree, as to confirm', () => {
    const ghost = byId('DATA-07');
    expect(ghost.status).toBe('confirm');
    expect(ghost.text).toContain('To confirm: no step collects this value.');
    expect(ghost.text).toContain('Shown in: Review request (source step to confirm).');
    const days = byId('DATA-04');
    expect(days.status).toBe('confirm');
    expect(days.text).toContain('To confirm: the steps disagree on the type (Number, Text).');
    expect(days.refs).toEqual(['days', 't_apply', 't_hr']);
  });
});

describe('screens', () => {
  const { screens } = derive();

  it('numbers one UI item per step that has a form', () => {
    expect(screens.items.filter((i) => i.reqId).map((i) => [i.reqId, i.refs[0]])).toEqual([
      ['UI-01', 't_apply'],
      ['UI-02', 't_review'],
      ['UI-03', 't_hr'],
    ]);
    expect(screens.items[0].text).toBe(
      'Screen "Leave request" for the step "Submit leave request", completed by Employee.'
    );
    expect(screens.items[1].text).toBe('About: Tell us when you will be away.');
  });

  it('builds a field table without sections and notes', () => {
    const table = screens.tables[0];
    expect(table.rows.map((r) => r.key)).toEqual([
      'employeeName',
      'leaveType',
      'startDate',
      'days',
      'reason',
      'certificate',
    ]);
    expect(table.rows[0]).toMatchObject({
      label: 'Employee name',
      type: 'Short text',
      required: 'required',
      validation: 'at least 2 characters; at most 80 characters',
      showWhen: '',
    });
    expect(table.rows[1].note).toBe('options: Annual, Sick');
    expect(table.rows[4].showWhen).toBe('shown only when "Leave type" is "Sick"');
    expect(table.rows[5].showWhen).toBe('shown only when "Leave type" is one of "Sick"');
    expect(table.rows[5].required).toBe('optional');
  });

  it('writes a field row as one line and flags a display field without a source', () => {
    const rowText = screens.items.map((i) => i.text);
    expect(rowText).toContain(
      'Reason: Paragraph, optional; shown only when "Leave type" is "Sick".'
    );
    expect(rowText).toContain(
      'Employee name: Shown from an earlier step (from the step "Submit leave request").'
    );
    const ghost = screens.items.find((i) => i.refs[1] === 'ghost')!;
    expect(ghost.status).toBe('confirm');
    expect(ghost.text).toBe('Ghost value: Shown from an earlier step (source step to confirm).');
    expect(screens.tables[1].taskName).toBe('Review request');
    expect(screens.tables[1].lane).toBe('Manager');
  });

  it('uses the step name as the title and drops the lane when there is none', () => {
    const g = graph();
    g.elements.find((e) => e.id === 't_hr')!.laneId = undefined;
    const { screens: s } = derive(forms(), g);
    expect(s.items.find((i) => i.reqId === 'UI-03')!.text).toBe(
      'Screen "Record in HR" for the step "Record in HR".'
    );
  });

  it('flags a screen without fields and a choice without options', () => {
    const f = forms();
    f.t_hr = createFormSpec('t_hr', { fields: [] });
    f.t_review.fields.push(field('mode', { kind: 'select', label: 'Mode' }));
    const { screens: s } = derive(f);
    const empty = s.items.filter((i) => i.refs[0] === 't_hr' && !i.reqId);
    expect(empty.map((i) => [i.text, i.status])).toEqual([
      ['To confirm: this screen has no fields yet.', 'confirm'],
    ]);
    const mode = s.tables[1].rows.find((r) => r.key === 'mode')!;
    expect(mode).toMatchObject({ note: 'options to confirm', status: 'confirm' });
  });

  it('skips a form whose step is not in the diagram', () => {
    const f = forms();
    f.gone = createFormSpec('gone', { fields: [field('x')] });
    const d = derive(f);
    expect(d.screens.tables.map((t) => t.taskId)).toEqual(['t_apply', 't_review', 't_hr']);
    expect(d.data.items.some((i) => i.refs[0] === 'x')).toBe(false);
  });

  it('describes date bounds, visibility operators and booleans in words', () => {
    const f = forms();
    f.t_hr = createFormSpec('t_hr', {
      fields: [
        field('flag', { kind: 'boolean', label: 'Flag' }),
        field('when', {
          kind: 'date',
          label: 'When',
          rules: { dateMin: '2027-01-01', dateMax: 'today+7', disallowPast: true },
          showIf: { field: 'flag', op: 'eq', value: true },
        }),
        field('amount', {
          kind: 'currency',
          label: 'Amount',
          currency: 'IDR',
          rules: { min: 0 },
          showIf: { field: 'flag', op: 'filled' },
        }),
        field('late', {
          kind: 'date',
          label: 'Late',
          rules: { dateMax: 'today-1' },
          readOnly: true,
          showIf: { field: 'missing', op: 'gte', value: 3 },
        }),
      ],
    });
    const rows = derive(f).screens.tables[2].rows;
    expect(rows[1].validation).toBe(
      'not before 2027-01-01; not after 7 days after today; not in the past'
    );
    expect(rows[1].showWhen).toBe('shown only when "Flag" is yes');
    expect(rows[2].validation).toBe('at least 0; currency IDR');
    expect(rows[2].showWhen).toBe('shown only when "Flag" is filled in');
    expect(rows[3].required).toBe('optional, read-only');
    expect(rows[3].validation).toBe('not after yesterday');
    expect(rows[3].showWhen).toBe('shown only when "missing" is at least 3');
  });
});

describe('stale-form questions', () => {
  it('asks about a form whose stored context hash no longer matches', () => {
    const { questions } = derive();
    expect(questions.items).toEqual([
      {
        reqId: 'Q-01',
        text: 'The form of the step "Review request" may no longer match the process. Check its fields.',
        refs: ['t_review'],
        status: 'confirm',
        origin: 'derived',
      },
    ]);
  });

  it('asks nothing when the hash matches or is absent', () => {
    const g = graph();
    const f = forms();
    const ctx = buildFormContext(g);
    f.t_review.meta.contextHash = contextHash(ctx, 't_review');
    expect(derive(f, g).questions.items).toEqual([]);
  });
});

describe('Indonesian output', () => {
  it('writes the patterns in Indonesian and keeps the user labels', () => {
    const d = derive(forms(), graph(), 'id');
    expect(d.data.items[0].text).toBe(
      'Employee name (employeeName): Teks, wajib diisi. Dikumpulkan di: Submit leave request. ' +
        'Validasi: minimal 2 karakter; maksimal 80 karakter. ' +
        'Ditampilkan di: Review request (nilai dari Submit leave request).'
    );
    expect(d.screens.items[0].text).toBe(
      'Layar "Leave request" untuk langkah "Submit leave request", dikerjakan oleh Employee.'
    );
    expect(d.questions.items[0].text).toContain('Formulir pada langkah "Review request"');
  });

  it('has the same wording keys in both languages', () => {
    expect(Object.keys(FORMS_TEXT.id).sort()).toEqual(Object.keys(FORMS_TEXT.en).sort());
  });
});

describe('ids and hashes', () => {
  it('keeps old numbers when a field goes away and a new one comes', () => {
    const first = derive();
    const f = forms();
    f.t_apply.fields = f.t_apply.fields.filter((x) => x.key !== 'leaveType');
    f.t_apply.fields.push(field('extra', { label: 'Extra' }));
    const next = deriveForms({ graph: graph(), forms: f, lang: 'en', registry: first.registry });
    const idOf = (d: typeof next, key: string) =>
      d.data.items.find((i) => i.refs[0] === key)?.reqId;
    expect(idOf(next, 'startDate')).toBe(idOf(first, 'startDate'));
    expect(idOf(next, 'decision')).toBe(idOf(first, 'decision'));
    expect(idOf(next, 'leaveType')).toBeUndefined();
    expect(idOf(next, 'extra')).toBe('DATA-09');
    expect(next.screens.items[0].reqId).toBe('UI-01');
  });

  it('has no sections for a diagram without forms', () => {
    const d = derive({});
    expect(d.data.items).toEqual([]);
    expect(d.screens.items).toEqual([]);
    expect(d.screens.tables).toEqual([]);
    expect(d.questions.items).toEqual([]);
    expect(d.registry.issued).toEqual({});
  });

  it('is deterministic, and its hash follows the forms, not the id registry', () => {
    const a = derive();
    expect(derive().data.hash).toBe(a.data.hash);
    const f = forms();
    f.t_apply.fields[0].label = 'Full name';
    expect(derive(f).data.hash).not.toBe(a.data.hash);
    expect(derive(f).screens.hash).not.toBe(a.screens.hash);
    const g = graph();
    g.elements.find((e) => e.id === 't_review')!.name = 'Check request';
    expect(derive(forms(), g).questions.hash).not.toBe(a.questions.hash);
  });
});
