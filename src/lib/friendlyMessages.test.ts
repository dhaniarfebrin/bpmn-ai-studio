import { afterEach, describe, expect, it } from 'vitest';
import { t } from '@/i18n';
import { useAppStore } from '@/store/useAppStore';
import {
  collapseRepeats,
  friendlyImportEntry,
  friendlyIssue,
  friendlyNormalizeWarning,
  kindLabel,
  withElementNames,
} from './friendlyMessages';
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

  // The start/end scope and the boundary trigger are reworded for readers; the rest keeps the message.
  const reworded = new Set([0, 1, 2, 4]);

  it('keeps the English text identical to the validator message with names resolved', () => {
    const same = issues.filter((_, index) => !reworded.has(index));
    expect(same.map((issue) => friendlyIssue(issue, graph))).toEqual(
      same.map((issue) => withElementNames(issue.message, graph)),
    );
  });

  it('calls a process without pools "the diagram" instead of showing its id', () => {
    expect([0, 1, 2, 4].map((index) => friendlyIssue(issues[index], graph))).toEqual([
      'Pool "Sales" has no start event',
      'The diagram has 2 start events',
      'The diagram has no end event',
      '"Timeout" boundary event has no trigger',
    ]);
    useAppStore.setState({ locale: 'id' });
    expect(friendlyIssue(issues[2], null)).toBe('Diagram belum punya end event');
  });

  it('translates known codes to Indonesian and falls back to the message for unknown ones', () => {
    useAppStore.setState({ locale: 'id' });
    expect(friendlyIssue(issues[0], graph)).toBe('Pool "Sales" belum punya start event');
    expect(friendlyIssue(issues[1], null)).toBe('Diagram punya 2 start event');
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

  describe('errors that block an import', () => {
    const blockGraph = {
      ...graph,
      elements: [
        { id: 'LinkEvent_1', type: 'bpmn:IntermediateCatchEvent', name: 'Jump' },
        { id: 'LinkEvent_2', type: 'bpmn:IntermediateThrowEvent', name: '' },
        { id: 'Sub_1', type: 'bpmn:SubProcess', name: 'Handler' },
        { id: 'Sub_2', type: 'bpmn:SubProcess', name: '' },
      ],
    } as unknown as RichGraph;
    const cases = [
      { code: 'link-unpaired', message: 'LinkEvent_1 is a link event without linkName', elementId: 'LinkEvent_1' },
      { code: 'link-unpaired', message: 'LinkEvent_2 is a link event without linkName', elementId: 'LinkEvent_2' },
      { code: 'link-unpaired', message: 'link Back needs exactly one throw and one catch, found 2 throw / 0 catch' },
      { code: 'event-subprocess-start', message: 'Sub_1 event subprocess needs exactly one start event, found 2', elementId: 'Sub_1' },
      { code: 'event-subprocess-start', message: 'Sub_2 event subprocess start needs a trigger definition', elementId: 'Start_9' },
      { code: 'event-subprocess-flow', message: 'Sub_1 event subprocess cannot take sequence flow f1', elementId: 'Sub_1', flowId: 'f1' },
      { code: 'invalid-event-subprocess', message: 'Sub_2 is bpmn:Task; only bpmn:SubProcess can be an event subprocess', elementId: 'Sub_2' },
    ];

    it('says it in plain English, with the name or "unnamed" and never the raw id', () => {
      const texts = cases.map((issue) => friendlyIssue(issue, blockGraph));
      expect(texts).toEqual([
        '"Jump" off-page link has no link name',
        'An unnamed off-page link has no link name',
        'Off-page link "Back" needs exactly one throw and one catch event, found 2 throw and 0 catch',
        '"Handler" event sub-process needs exactly one start event, found 2',
        'An unnamed event sub-process needs a trigger on its start event, such as a message or a timer',
        '"Handler" event sub-process cannot have sequence flows connected to it',
        'An unnamed element is not a sub-process, so it cannot be an event sub-process',
      ]);
      for (const text of texts) expect(text).not.toMatch(/LinkEvent_|Sub_\d|Start_9/);
    });

    it('says it in Indonesian for every one of them', () => {
      useAppStore.setState({ locale: 'id' });
      const texts = cases.map((issue) => friendlyIssue(issue, blockGraph));
      expect(texts[0]).toBe('Link antar-halaman "Jump" belum punya nama link');
      expect(texts[1]).toBe('Link antar-halaman tanpa nama belum punya nama link');
      expect(texts[3]).toBe('Sub-proses event "Handler" harus punya tepat satu start event, ditemukan 2');
      for (const [index, text] of texts.entries()) {
        expect(text, cases[index].message).not.toBe(withElementNames(cases[index].message, blockGraph));
        expect(text).not.toMatch(/ is |needs exactly|cannot take/);
      }
    });
  });
});

describe('friendlyImportEntry', () => {
  const entries = [
    'bpmn:ChoreographyTask Task_1 skipped: unsupported BPMN element',
    'bpmn:TextAnnotation A1 skipped: a diagram of black boxes has no process to hold it',
    'bpmn:SequenceFlow F1 skipped: references skipped element M',
    'bpmn:BoundaryEvent M skipped: 2 event definitions (multiple or parallel multiple event) are not supported',
    'bpmn:StartEvent S skipped: unsupported event definition Foo',
    'bpmn:LaneSet L1 skipped: its own properties are not preserved',
    'bpmn:Task b10 skipped: foreign content <x:y> is not preserved',
    'bpmn:Definitions sid-1234 skipped: imports is not preserved',
    'bpmn:Definitions sid-1234 skipped: extensionElements is not preserved',
    '<zzz> skipped: unknown content inside a typed element (line 4)',
    '<task> attribute skipped: its prefix "camunda" has no namespace declaration, the element is kept (line 9)',
    'pool Customer had no lanes; added Lane_Pool_1',
    'element b1 references a category without a group',
  ];

  it('turns every importer note into plain English without type names, ids of the file or jargon', () => {
    const texts = entries.map((entry) => friendlyImportEntry(entry, graph));
    expect(texts[0]).toBe('Choreography task "Task_1" is not supported yet and was left out');
    expect(texts[7]).toBe('File-level information (links to other files) cannot be kept');
    expect(texts[8]).toBe('File-level information (extra settings) cannot be kept');
    expect(texts[6]).toBe('Extra content <x:y> inside "Other" cannot be kept');
    expect(texts[11]).toBe('Pool "Customer" had no lanes, so one lane was added');
    for (const text of texts) {
      expect(text).not.toMatch(/bpmn:|sid-1234|not preserved|skipped:|had no lanes;/);
    }
  });

  it('turns every importer note into Indonesian, none left in English', () => {
    useAppStore.setState({ locale: 'id' });
    const texts = entries.map((entry) => friendlyImportEntry(entry, graph));
    expect(texts[0]).toBe('Choreography task "Task_1" belum didukung dan dilewati');
    expect(texts[7]).toBe('Informasi tingkat file (tautan ke file lain) tidak bisa dipertahankan');
    for (const [index, text] of texts.entries()) {
      expect(text, entries[index]).not.toBe(entries[index]);
      expect(text).not.toMatch(/bpmn:|not preserved|skipped|is not supported/);
    }
  });

  it('names a skipped element by its name in the file when the importer kept it', () => {
    const names = { Task_1: 'Agree terms', F1: 'Yes' };
    expect(friendlyImportEntry(entries[0], graph, names)).toBe('Choreography task "Agree terms" is not supported yet and was left out');
    expect(friendlyImportEntry(entries[2], graph, names)).toBe(
      'Connection "Yes" was left out because it touches an element that was left out',
    );
  });

  it('keeps an entry nobody maps, with its names resolved', () => {
    expect(friendlyImportEntry('something new about b1', graph)).toBe('something new about "Timeout"');
  });
});

describe('collapseRepeats', () => {
  it('shows a repeated message once with its count and keeps the order', () => {
    const cut = t('friendly.flowCrossSubprocess');
    expect(collapseRepeats([cut, 'Other', cut])).toEqual([`${cut} (×2)`, 'Other']);
    expect(collapseRepeats(['a', 'b'])).toEqual(['a', 'b']);
  });
});
