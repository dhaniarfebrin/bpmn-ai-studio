import { describe, expect, it } from 'vitest';
import type { ScreenTable } from './derive/forms';
import type { RuleTable } from './derive/rules';
import type { DocItem } from './model';
import { placeTables, type TableWords } from './tables';

const words: TableWords = {
  field: 'Field',
  type: 'Type',
  required: 'Required',
  validation: 'Validation',
  showWhen: 'Shown when',
  notes: 'Notes',
  rule: 'Rule',
  note: 'Note',
};

const item = (text: string, extra: Partial<DocItem> = {}): DocItem => ({
  text,
  refs: [],
  status: 'ok',
  origin: 'derived',
  ...extra,
});

const screen: ScreenTable = {
  reqId: 'UI-01',
  taskId: 'Task_1',
  title: 'Leave form',
  taskName: 'Fill in request',
  rows: [
    {
      key: 'days',
      label: 'Days',
      type: 'Number',
      required: 'required',
      validation: 'at least 1',
      showWhen: '',
      note: '',
      status: 'ok',
    },
    {
      key: 'kind',
      label: 'Kind',
      type: 'Choice',
      required: 'optional',
      validation: '',
      showWhen: '',
      note: '',
      status: 'confirm',
    },
  ],
};

const rule: RuleTable = {
  decisionId: 'Decision_1',
  name: 'Approver',
  hitPolicy: 'UNIQUE',
  inputs: ['Days'],
  outputs: ['Approver'],
  rows: [
    { reqId: 'BR-02', when: ['> 5'], then: ['Director'] },
    { reqId: 'BR-03', when: ['<= 5'], then: [], note: 'Check' },
  ],
  usedBy: [],
};

describe('placeTables', () => {
  it('puts a screen table after the last line of its screen and drops the field lines', () => {
    const items = [
      item('Screen "Leave form".', { reqId: 'UI-01', refs: ['Task_1'] }),
      item('About: text.', { refs: ['Task_1'] }),
      item('Days: Number, required.', { refs: ['Task_1', 'days'] }),
      item('Kind: Choice, optional.', { refs: ['Task_1', 'kind'], status: 'confirm' }),
      item('Interface line.', { reqId: 'INT-01', refs: ['Task_2'] }),
    ];
    const out = placeTables(items, [screen], [], words);
    expect(out.items.map((i) => i.text)).toEqual([
      'Screen "Leave form".',
      'About: text.',
      'Interface line.',
    ]);
    expect(out.tables).toHaveLength(1);
    expect(out.tables[0].after).toBe(2);
    expect(out.tables[0].head).toEqual([
      'Field',
      'Type',
      'Required',
      'Validation',
      'Shown when',
      'Notes',
    ]);
    expect(out.tables[0].rows.map((r) => [r.cells[0], r.status])).toEqual([
      ['Days', 'ok'],
      ['Kind', 'confirm'],
    ]);
  });

  it('puts a decision table after its header line; the confirm status of a rule line moves to its row', () => {
    const items = [
      item('Approver: exactly one rule can match.', { refs: ['Decision_1'] }),
      item('When Days > 5.', { reqId: 'BR-02', refs: ['Decision_1', 'r1'] }),
      item('When Days <= 5.', { reqId: 'BR-03', refs: ['Decision_1', 'r2'], status: 'confirm' }),
      item('Closing line.'),
    ];
    const out = placeTables(items, [], [rule], words);
    expect(out.items.map((i) => i.text)).toEqual([
      'Approver: exactly one rule can match.',
      'Closing line.',
    ]);
    const [table] = out.tables;
    expect(table.after).toBe(1);
    expect(table.head).toEqual(['Rule', 'Days', 'Approver', 'Note']);
    expect(table.rows).toEqual([
      { cells: ['BR-02', '> 5', 'Director', ''], status: 'ok', refs: ['Decision_1'] },
      { cells: ['BR-03', '<= 5', '', 'Check'], status: 'confirm', refs: ['Decision_1'] },
    ]);
  });

  it('keeps every line when the anchor of a table is missing', () => {
    const items = [
      item('Days: Number, required.', { refs: ['Task_1', 'days'] }),
      item('When Days > 5.', { reqId: 'BR-02' }),
    ];
    const out = placeTables(items, [screen], [rule], words);
    expect(out.items).toEqual(items);
    expect(out.tables).toEqual([]);
  });
});
