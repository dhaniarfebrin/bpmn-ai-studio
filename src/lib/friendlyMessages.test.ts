import { afterEach, describe, expect, it } from 'vitest';
import { t } from '@/i18n';
import { useAppStore } from '@/store/useAppStore';
import { friendlyIssue, friendlyNormalizeWarning, kindLabel, withElementNames } from './friendlyMessages';
import type { RichGraph } from './richGraphSchema';

const graph = {
  version: 1,
  description: '',
  meta: { createdAt: '', updatedAt: '', originalPrompt: '', editHistory: [] },
  process: { id: 'process_1', name: 'Process', kind: 'process' },
  elements: [
    { id: 'b1', type: 'bpmn:BoundaryEvent', name: 'Timeout' },
    { id: 'b10', type: 'bpmn:Task', name: 'Other' },
    { id: 'x', type: 'bpmn:Task', name: '' },
    { id: 'task.1', type: 'bpmn:Task', name: 'Dotted' },
    { id: 'task$2', type: 'bpmn:Task', name: 'Dollar' },
    { id: 'task-3', type: 'bpmn:Task', name: 'Dashed' },
    { id: 'grp_1', type: 'bpmn:Task', name: 'Manual Step' },
  ],
  flows: [{ id: 'flow_1', from: 'b1', to: 'b10', kind: 'sequence', label: 'Yes' }],
  pools: [{ id: 'pool_1', name: 'Sales' }],
  lanes: [{ id: 'lane_1', name: 'Legal', order: 0 }],
} as unknown as RichGraph;

describe('withElementNames', () => {
  it('replaces a named id', () => {
    expect(withElementNames('b1 timer has no duration', graph)).toBe('"Timeout" timer has no duration');
  });
  it('matches whole ids only, longest first', () => {
    expect(withElementNames('b10 and b1', graph)).toBe('"Other" and "Timeout"');
    expect(withElementNames('b100 stays', graph)).toBe('b100 stays');
  });
  it('handles ids with ., - and $', () => {
    expect(withElementNames('task.1, task$2 and task-3 failed', graph)).toBe(
      '"Dotted", "Dollar" and "Dashed" failed',
    );
    expect(withElementNames('taskX1 stays', graph)).toBe('taskX1 stays');
  });
  it('does not match a named id inside a longer hyphenated id', () => {
    expect(withElementNames('b1-x is odd', graph)).toBe('b1-x is odd');
    expect(withElementNames('x-b1 is odd', graph)).toBe('x-b1 is odd');
  });
  it('names flows by label, and pools and lanes by name', () => {
    expect(withElementNames('flow_1 in pool_1 / lane_1', graph)).toBe('"Yes" in "Sales" / "Legal"');
  });
  it('keeps unnamed ids and tolerates a null graph', () => {
    expect(withElementNames('x is lonely', graph)).toBe('x is lonely');
    expect(withElementNames('b1 here', null)).toBe('b1 here');
  });
});

afterEach(() => useAppStore.setState({ locale: 'en' }));

describe('kindLabel', () => {
  it('maps types to plain words', () => {
    expect(kindLabel('bpmn:UserTask')).toBe(t('kind.step'));
    expect(kindLabel('bpmn:ExclusiveGateway')).toBe(t('kind.decision'));
    expect(kindLabel('bpmn:StartEvent')).toBe(t('kind.start'));
    expect(kindLabel('bpmn:EndEvent')).toBe(t('kind.end'));
    expect(kindLabel('bpmn:IntermediateCatchEvent')).toBe(t('kind.event'));
    expect(kindLabel('bpmn:CallActivity')).toBe(t('kind.subprocess'));
    expect(kindLabel('bpmn:TextAnnotation')).toBe(t('kind.note'));
    expect(kindLabel('bpmn:DataStoreReference')).toBe(t('kind.data'));
    expect(kindLabel('bpmn:Group')).toBe(t('kind.group'));
  });

  it('speaks Indonesian when the locale is id', () => {
    useAppStore.setState({ locale: 'id' });
    expect(kindLabel('bpmn:UserTask')).toBe('langkah');
    expect(kindLabel('bpmn:ExclusiveGateway')).toBe('keputusan');
  });
});

describe('friendlyNormalizeWarning', () => {
  it('hides cosmetic repairs', () => {
    const out = friendlyNormalizeWarning({ code: 'lane-order', message: 'lane lane_1: order 3 -> 0' }, graph);
    expect(out.visible).toBe(false);
  });
  it('keeps content-affecting repairs visible in plain words', () => {
    expect(
      friendlyNormalizeWarning({ code: 'dangling-flow', message: 'flow f1: endpoint zz is not an element' }, graph),
    ).toEqual({ text: t('friendly.danglingFlow'), visible: true });
    expect(
      friendlyNormalizeWarning({ code: 'group-missing', message: 'element grp_1: group G has no matching frame' }, graph),
    ).toEqual({ text: '"Manual Step" refers to a group frame that does not exist.', visible: true });
    expect(
      friendlyNormalizeWarning({ code: 'link-unpaired', message: 'link DUP: only throw event' }, graph),
    ).toEqual({ text: 'Off-page link "DUP" has no matching partner.', visible: true });
  });
  it('uses a generic subject when the id is empty', () => {
    const warning = { code: 'subprocess-unknown', message: 'element : not a sub-process' };
    expect(friendlyNormalizeWarning(warning, graph).text).toBe(
      'An element was moved out of something that is not a sub-process.',
    );
    useAppStore.setState({ locale: 'id' });
    expect(friendlyNormalizeWarning(warning, graph).text).toMatch(/^Sebuah elemen /);
    expect(friendlyNormalizeWarning(warning, graph).text).not.toContain('""');
  });
  it('names a boundary event or a lane when the id is known, and stays generic when it is not', () => {
    expect(
      friendlyNormalizeWarning({ code: 'boundary-unknown-host', message: 'element b1: host missing' }, graph).text,
    ).toBe('Boundary event "Timeout" was detached because its host cannot carry one.');
    expect(
      friendlyNormalizeWarning({ code: 'boundary-unknown-host', message: 'element : host missing' }, graph).text,
    ).toBe('A boundary event was detached because its host cannot carry one.');
    expect(
      friendlyNormalizeWarning({ code: 'lane-parent-cycle', message: 'lane : cycle' }, graph).text,
    ).toBe('A lane was nested inside itself, so the nesting was removed.');
  });
});

describe('friendlyIssue', () => {
  const issues = [
    { code: 'no-start', message: 'pool pool_1 has no start event' },
    { code: 'multiple-start', message: 'process process_1 has 2 start events' },
    { code: 'no-end', message: 'process process_1 has no end event' },
    { code: 'timer-no-detail', message: 'b1 timer has no duration/date/cycle', elementId: 'b1' },
    { code: 'boundary-no-trigger', message: 'b1 has no boundary trigger', elementId: 'b1' },
    { code: 'degenerate-gateway', message: 'b10 gateway has one outgoing flow', elementId: 'b10' },
    { code: 'gateway-no-in', message: 'b10 gateway has no incoming flow', elementId: 'b10' },
    { code: 'conditional-no-condition', message: 'b1 conditional event has no condition', elementId: 'b1' },
    { code: 'link-cross-pool', message: 'link DUP pairs events in different pools (a -> b)' },
    { code: 'black-box-content', message: 'pool pool_1 is a black box and cannot own lane lane_1' },
    { code: 'black-box-content', message: 'element b10 is inside a black box pool', elementId: 'b10' },
  ];

  it('keeps the English text identical to the validator message with names resolved', () => {
    expect(issues.map((issue) => friendlyIssue(issue, graph))).toEqual(
      issues.map((issue) => withElementNames(issue.message, graph)),
    );
  });

  it('translates known codes to Indonesian and falls back to the message for unknown ones', () => {
    useAppStore.setState({ locale: 'id' });
    expect(friendlyIssue(issues[0], graph)).toBe('pool "Sales" belum punya start event');
    expect(friendlyIssue(issues[1], null)).toBe('proses process_1 punya 2 start event');
    expect(friendlyIssue(issues[3], graph)).toBe('Timer "Timeout" belum punya durasi, tanggal, atau siklus');
    expect(friendlyIssue(issues[5], graph)).toBe('Gateway "Other" hanya punya satu alur keluar');
    expect(friendlyIssue(issues[8], graph)).toBe(
      'Link DUP menghubungkan event di pool yang berbeda (a -> b)',
    );
    expect(friendlyIssue({ code: 'weird', message: 'b1 is odd' }, graph)).toBe('"Timeout" is odd');
  });

  it('translates the black-box content issues, naming the pool, lane and step', () => {
    useAppStore.setState({ locale: 'id' });
    expect(friendlyIssue(issues[9], graph)).toBe(
      'Pool "Sales" adalah pool kosong (black box), jadi tidak bisa punya lane "Legal"',
    );
    expect(friendlyIssue(issues[10], graph)).toBe(
      'Langkah "Other" ada di dalam pool kosong (black box), yang tidak bisa berisi langkah',
    );
  });

  it('never shows the raw id of an unnamed gateway', () => {
    const gateway = (code: string, message: string) => ({ code, message, elementId: 'x' });
    const unnamed = [
      gateway('degenerate-gateway', 'x gateway has one outgoing flow'),
      gateway('gateway-no-in', 'x gateway has no incoming flow'),
      gateway('gateway-no-out', 'x gateway has no outgoing flow'),
    ];
    expect(unnamed.map((issue) => friendlyIssue(issue, graph))).toEqual([
      'An unnamed gateway has one outgoing flow',
      'An unnamed gateway has no incoming flow',
      'An unnamed gateway has no outgoing flow',
    ]);
    useAppStore.setState({ locale: 'id' });
    expect(friendlyIssue(unnamed[0], graph)).toBe('Gateway tanpa nama hanya punya satu alur keluar');
    // Without a graph the id is all there is.
    expect(friendlyIssue(unnamed[0], null)).toBe('Gateway x hanya punya satu alur keluar');
  });

  it('frames an unknown normalize repair in Indonesian only', () => {
    const warning = { code: 'something-new', message: 'b1 changed' };
    expect(friendlyNormalizeWarning(warning, graph).text).toBe('"Timeout" changed');
    useAppStore.setState({ locale: 'id' });
    expect(friendlyNormalizeWarning(warning, graph).text).toBe(
      'Ada bagian diagram yang diperbaiki otomatis: "Timeout" changed',
    );
  });

  describe('standard-field checks', () => {
    const issues = [
      { code: 'event-gateway-target', message: 'b1 event-based gateway leads to bpmn:Task b10; it must lead to a catch event or a receive task', elementId: 'b1', flowId: 'flow_1' },
      { code: 'event-gateway-instantiate', message: 'b1 event-based gateway instantiates the process but has an incoming flow', elementId: 'b1' },
      { code: 'cancel-outside-transaction', message: 'b1 cancel boundary must be attached to a transaction', elementId: 'b1' },
      { code: 'cancel-outside-transaction', message: 'b1 cancel end event must be inside a transaction', elementId: 'b1' },
      { code: 'invalid-ref', message: 'b1 cannot point to a root element', elementId: 'b1' },
      { code: 'invalid-ref', message: 'b1 must point to a message, but Signal_1 is a signal', elementId: 'b1' },
      { code: 'invalid-ref', message: 'flow flow_1 cannot point to a root element', flowId: 'flow_1' },
      { code: 'dangling-ref', message: 'b1 points to missing error Error_9', elementId: 'b1' },
    ];
    const warnings = [
      { code: 'ref-invalid', message: 'element b1: ref Signal_1 removed, it must be a message, not a signal' },
      { code: 'script-misplaced', message: 'element b1: script removed, bpmn:UserTask is not a script task' },
      { code: 'interrupting-misplaced', message: 'element b1: isInterrupting removed, it is not the start of an event subprocess' },
      { code: 'interrupting-forced', message: 'element b1: an error start always interrupts, isInterrupting removed' },
      { code: 'gateway-flag-misplaced', message: 'element b1: instantiate and eventGatewayType removed, bpmn:Task is not an event-based gateway' },
      { code: 'gateway-flag-misplaced', message: 'element b1: a parallel event-based gateway must instantiate, eventGatewayType removed' },
    ];

    it('names the element and frames each issue in English', () => {
      const texts = issues.map((issue) => friendlyIssue(issue, graph));
      expect(texts).toEqual([
        '"Timeout" event-based gateway leads to "Other"; it must lead to a catch event or a receive task',
        '"Timeout" event-based gateway starts the process but has an incoming flow',
        '"Timeout" cancel boundary must be attached to a transaction',
        '"Timeout" cancel end event must be inside a transaction',
        '"Timeout" cannot point to a message, signal, error or escalation',
        '"Timeout" must point to a message, but its reference is a signal',
        '"Yes" cannot point to a message, signal, error or escalation',
        '"Timeout" points to a missing error: Error_9',
      ]);
    });

    it('shows every issue in Indonesian, none left in English', () => {
      useAppStore.setState({ locale: 'id' });
      for (const issue of issues) {
        const text = friendlyIssue(issue, graph);
        // Not the model's English message, named or not.
        expect(text).not.toBe(issue.message);
        expect(text).not.toBe(withElementNames(issue.message, graph));
        expect(text).not.toContain('Signal_1 is a');
      }
    });

    it('frames every repair as a visible sentence in both languages', () => {
      for (const locale of ['en', 'id'] as const) {
        useAppStore.setState({ locale });
        for (const warning of warnings) {
          const { text, visible } = friendlyNormalizeWarning(warning, graph);
          expect(visible).toBe(true);
          expect(text).toContain('"Timeout"');
          // Not the auto-fixed fallback, and not the raw English message.
          expect(text).not.toBe(friendlyNormalizeWarning({ code: 'x', message: warning.message }, graph).text);
          expect(text).not.toContain('bpmn:');
        }
      }
      useAppStore.setState({ locale: 'en' });
      expect(friendlyNormalizeWarning(warnings[1], graph).text).toBe('"Timeout" is not a script task, so its script was removed.');
      useAppStore.setState({ locale: 'id' });
      expect(friendlyNormalizeWarning(warnings[1], graph).text).toBe('"Timeout" bukan script task, jadi skripnya dihapus.');
    });
  });
});
