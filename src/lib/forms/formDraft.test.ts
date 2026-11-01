import { describe, expect, it } from 'vitest';
import { parseDraft } from './formDraft';

const REPLY = JSON.stringify({
  variables: [
    { key: 'startDate', type: 'date', label: 'Start' },
    { key: 'approved', type: 'boolean', label: 'OK "quoted" {braces}' },
  ],
  forms: [
    {
      taskId: 't1',
      fields: [
        { key: 'startDate', kind: 'date', label: 'Start date' },
        { key: 'reason', kind: 'textarea', label: 'Because ] and } and "x"' },
      ],
    },
    { taskId: 't2', fields: [{ key: 'approved', kind: 'boolean', label: 'Approve?' }] },
  ],
});

describe('parseDraft', () => {
  it('waits on an empty reply', () => {
    expect(parseDraft('')).toEqual({ stage: 'waiting', variables: 0, tasks: [] });
    expect(parseDraft('  \n')).toEqual({ stage: 'waiting', variables: 0, tasks: [] });
  });

  it('counts variables while the dictionary is written', () => {
    expect(parseDraft('{"variables":[{"key":"a","type":"text","label":"A"},{"key":"b",')).toEqual({
      stage: 'variables',
      variables: 1,
      tasks: [],
    });
  });

  it('reads a finished reply completely', () => {
    const d = parseDraft(REPLY);
    expect(d.stage).toBe('forms');
    expect(d.variables).toBe(2);
    expect(d.tasks.map((t) => [t.taskId, t.done, t.fields.length])).toEqual([
      ['t1', true, 2],
      ['t2', true, 1],
    ]);
    expect(d.tasks[0].fields[1]).toEqual({
      key: 'reason',
      kind: 'textarea',
      label: 'Because ] and } and "x"',
    });
  });

  it('never throws and never reports a field twice at every cut of the reply', () => {
    let lastFields = 0;
    for (let i = 0; i <= REPLY.length; i++) {
      const d = parseDraft(REPLY.slice(0, i));
      const fields = d.tasks.reduce((n, t) => n + t.fields.length, 0);
      expect(fields).toBeGreaterThanOrEqual(lastFields);
      expect(fields).toBeLessThanOrEqual(3);
      lastFields = fields;
    }
    expect(lastFields).toBe(3);
  });

  it('shows the task being written with the fields finished so far', () => {
    const cut = REPLY.slice(0, REPLY.indexOf('"reason"') + 12);
    const d = parseDraft(cut);
    expect(d.tasks).toEqual([
      {
        taskId: 't1',
        fields: [{ key: 'startDate', kind: 'date', label: 'Start date' }],
        done: false,
      },
    ]);
  });
});
