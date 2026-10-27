import { describe, expect, it } from 'vitest';
import { kindLabel, withElementNames } from './friendlyMessages';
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
  ],
  flows: [],
} as unknown as RichGraph;

describe('withElementNames', () => {
  it('replaces a named id', () => {
    expect(withElementNames('b1 timer has no duration', graph)).toBe('"Timeout" timer has no duration');
  });
  it('matches whole ids only, longest first', () => {
    expect(withElementNames('b10 and b1', graph)).toBe('"Other" and "Timeout"');
    expect(withElementNames('b100 stays', graph)).toBe('b100 stays');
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
