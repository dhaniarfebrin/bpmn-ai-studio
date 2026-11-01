import { describe, expect, it } from 'vitest';
import { getTemplate } from '@/features/chat/templates';
import { checkForms, fixAiForms } from './formConsistency';
import { buildFormContext } from './formContext';
import {
  AiFieldSchema,
  specFromAi,
  type AiField,
  type AiTaskForm,
  type AiVariable,
} from './formSpec';

const ctx = buildFormContext(getTemplate('leave-request', 'en'));
const f = (key: string, patch: Partial<AiField> = {}): AiField => ({
  key,
  kind: 'text',
  label: key,
  ...patch,
});
const task = (taskId: string, ...fields: AiField[]): AiTaskForm => ({ taskId, fields });
const v = (key: string, type: AiVariable['type'], options?: AiVariable['options']): AiVariable => ({
  key,
  type,
  label: key,
  ...(options ? { options } : {}),
});
const find = (forms: AiTaskForm[], id: string, key: string) =>
  forms.find((x) => x.taskId === id)!.fields.find((x) => x.key === key)!;

describe('fixAiForms: one type per key', () => {
  it('turns a field into the dictionary type', () => {
    const r = fixAiForms({
      ctx,
      variables: [v('approved', 'boolean')],
      forms: [
        task('t_form', f('days', { kind: 'number' })),
        task(
          't_review',
          f('approved', {
            kind: 'radio',
            options: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
              { value: 'c', label: 'C' },
            ],
            required: true,
          })
        ),
      ],
    });
    const fixed = find(r.forms, 't_review', 'approved');
    expect(fixed.kind).toBe('boolean');
    expect(fixed.options).toBeUndefined();
    expect(fixed.required).toBe(true);
    expect(AiFieldSchema.safeParse(fixed).success).toBe(true);
    expect(r.diagnostics.map((d) => d.message)).toContain('Form field type fixed');
  });

  it('first form wins when the dictionary has no entry, later forms follow', () => {
    const r = fixAiForms({
      ctx,
      variables: [],
      forms: [
        task('t_form', f('days', { kind: 'number', rules: { min: 1 } })),
        task('t_review', f('days', { kind: 'text', rules: { maxLength: 5 } })),
      ],
    });
    const later = find(r.forms, 't_review', 'days');
    expect(later.kind).toBe('number');
    expect(later.rules).toBeUndefined();
    expect(r.variables).toEqual([expect.objectContaining({ key: 'days', type: 'number' })]);
  });

  it('lets a stored form decide over the model dictionary', () => {
    const r = fixAiForms({
      ctx,
      variables: [v('days', 'text')],
      known: new Map([['t_form', [{ key: 'days', kind: 'number' as const }]]]),
      forms: [task('t_review', f('days', { kind: 'text' }))],
    });
    expect(find(r.forms, 't_review', 'days').kind).toBe('number');
  });

  it('accepts a checklist for an enum and a file or textarea for text', () => {
    const r = fixAiForms({
      ctx,
      variables: [v('docs', 'text'), v('tags', 'enum'), v('note', 'text')],
      forms: [
        task(
          't_form',
          f('docs', { kind: 'file' }),
          f('tags', { kind: 'checklist', options: [{ value: 'x', label: 'X' }] }),
          f('note', { kind: 'textarea' })
        ),
      ],
    });
    expect(r.diagnostics).toEqual([]);
  });

  it('keeps an enum field as it is and follows it in the dictionary when no options exist to retype from', () => {
    const r = fixAiForms({
      ctx,
      variables: [v('kind', 'enum')],
      forms: [task('t_form', f('kind', { kind: 'text' }))],
    });
    expect(find(r.forms, 't_form', 'kind').kind).toBe('text');
    expect(r.variables.find((x) => x.key === 'kind')!.type).toBe('text');
  });

  it('retypes to enum from the dictionary options', () => {
    const r = fixAiForms({
      ctx,
      variables: [v('type', 'enum', [{ value: 'a', label: 'A' }])],
      forms: [task('t_form', f('type', { kind: 'text' }))],
    });
    const fixed = find(r.forms, 't_form', 'type');
    expect(fixed.kind).toBe('select');
    expect(fixed.options).toEqual([{ value: 'a', label: 'A' }]);
  });
});

describe('fixAiForms: display fields', () => {
  it('names the source task', () => {
    const r = fixAiForms({
      ctx,
      variables: [],
      forms: [
        task('t_form', f('startDate', { kind: 'date' })),
        task('t_review', f('startDate', { kind: 'display' })),
      ],
    });
    expect(find(r.forms, 't_review', 'startDate').sourceTaskId).toBe('t_form');
  });

  it('reads a value from a task more than two levels back', () => {
    const chain = buildFormContext(getTemplate('customer-complaint', 'en'));
    const r = fixAiForms({
      ctx: chain,
      variables: [],
      forms: [
        task('t_log', f('complaint', { kind: 'textarea' })),
        task('t_solve', f('done', { kind: 'boolean' })),
        task('t_investigate', f('finding', { kind: 'textarea' })),
        task('t_fix', f('done2', { kind: 'boolean' })),
        task('t_close', f('complaint', { kind: 'display' })),
      ],
    });
    expect(find(r.forms, 't_close', 'complaint').sourceTaskId).toBe('t_log');
  });

  it('turns a display without a source into an input, using the dictionary type', () => {
    const r = fixAiForms({
      ctx,
      variables: [v('amount', 'number')],
      forms: [
        task('t_form', f('days', { kind: 'number' })),
        task('t_review', f('amount', { kind: 'display', help: 'h' })),
      ],
    });
    const fixed = find(r.forms, 't_review', 'amount');
    expect(fixed.kind).toBe('number');
    expect(fixed.help).toBe('h');
    expect(fixed.sourceTaskId).toBeUndefined();
  });

  it('leaves a display alone while a task before it has no form yet', () => {
    const r = fixAiForms({
      ctx,
      variables: [],
      forms: [task('t_review', f('startDate', { kind: 'display' }))],
    });
    expect(find(r.forms, 't_review', 'startDate').kind).toBe('display');
    expect(r.diagnostics[0].level).toBe('info');
  });

  it('points a repeated display at the task that collects the value', () => {
    const r = fixAiForms({
      ctx,
      variables: [],
      forms: [
        task('t_form', f('startDate', { kind: 'date' })),
        task('t_review', f('startDate', { kind: 'display' })),
        task('t_hr', f('startDate', { kind: 'display' })),
      ],
    });
    expect(find(r.forms, 't_hr', 'startDate').kind).toBe('display');
    expect(find(r.forms, 't_hr', 'startDate').sourceTaskId).toBe('t_form');
  });
});

describe('checkForms', () => {
  it('reports no type conflict for a file field and a text dictionary entry', () => {
    const forms = [
      specFromAi(task('t_form', f('doc', { kind: 'file' }), f('days', { kind: 'number' })), {
        newId: (() => {
          let n = 0;
          return () => `i${++n}`;
        })(),
      }),
    ];
    const issues = checkForms(forms, ctx, [v('doc', 'text'), v('days', 'number')]);
    expect(issues.filter((i) => i.code === 'keyTypeConflict')).toEqual([]);
  });

  it('flags a task before a gateway that has no decision field', () => {
    const forms = [
      specFromAi(task('t_review', f('note', { kind: 'textarea' })), { newId: () => 'x1' }),
    ];
    expect(checkForms(forms, ctx).map((i) => i.code)).toContain('gatewayNoDecision');
  });
});
