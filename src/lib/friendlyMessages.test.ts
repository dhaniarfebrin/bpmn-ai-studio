import { describe, expect, it } from 'vitest';
import { friendlyNormalizeWarning, kindLabel, withElementNames } from './friendlyMessages';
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

describe('kindLabel', () => {
  it('maps types to plain words', () => {
    expect(kindLabel('bpmn:UserTask')).toBe('step');
    expect(kindLabel('bpmn:ExclusiveGateway')).toBe('decision');
    expect(kindLabel('bpmn:StartEvent')).toBe('start');
    expect(kindLabel('bpmn:EndEvent')).toBe('end');
    expect(kindLabel('bpmn:IntermediateCatchEvent')).toBe('event');
    expect(kindLabel('bpmn:CallActivity')).toBe('sub-process');
    expect(kindLabel('bpmn:TextAnnotation')).toBe('note');
    expect(kindLabel('bpmn:DataStoreReference')).toBe('data');
    expect(kindLabel('bpmn:Group')).toBe('group');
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
    ).toEqual({ text: 'A connection was removed because one of its ends is missing.', visible: true });
    expect(
      friendlyNormalizeWarning({ code: 'group-missing', message: 'element grp_1: group G has no matching frame' }, graph),
    ).toEqual({ text: '"Manual Step" refers to a group frame that does not exist.', visible: true });
    expect(
      friendlyNormalizeWarning({ code: 'link-unpaired', message: 'link DUP: only throw event' }, graph),
    ).toEqual({ text: 'Off-page link "DUP" has no matching partner.', visible: true });
  });
});
