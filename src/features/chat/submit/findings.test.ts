import { describe, expect, it } from 'vitest';
import type { RichGraph } from '@/lib/richGraphSchema';
import { findingsPayload, parseFindings } from './findings';

const graph = {
  elements: [
    { id: 'task_review', type: 'bpmn:UserTask', name: 'Review' },
    { id: 'gw', type: 'bpmn:ExclusiveGateway', name: '' },
  ],
  flows: [],
} as unknown as RichGraph;

describe('parseFindings', () => {
  it('takes the lines out of the text and names the step from the graph', () => {
    const reply = 'Two problems.\nFINDING: task_review | No reject path | Add a rejection path after Review\n- FINDING: gw | No label | Label both ways | yes and no';
    expect(parseFindings(reply, graph)).toEqual({
      text: 'Two problems.',
      findings: [
        { elementId: 'task_review', name: 'Review', problem: 'No reject path', fix: 'Add a rejection path after Review' },
        { elementId: 'gw', name: 'decision', problem: 'No label', fix: 'Label both ways | yes and no' },
      ],
    });
  });

  it('keeps a finding with an unknown id, without an id or a name', () => {
    expect(parseFindings('FINDING: ghost | Problem | Fix it', graph).findings).toEqual([{ problem: 'Problem', fix: 'Fix it' }]);
    expect(parseFindings('FINDING: task_review | Problem | Fix it', null).findings).toEqual([{ problem: 'Problem', fix: 'Fix it' }]);
  });

  it('keeps a malformed line as a bullet, without the prefix or a known id', () => {
    const { text, findings } = parseFindings('Check:\nFINDING: task_review | Nobody is told\nFINDING: just words', graph);
    expect(text).toBe('Check:\n- Nobody is told\n- just words');
    expect(findings).toEqual([]);
  });

  it('drops duplicates and everything after eight', () => {
    const lines = Array.from({ length: 10 }, (_, i) => `FINDING: gw | Problem ${i} | Fix ${i}`);
    const { text, findings } = parseFindings([lines[0], ...lines].join('\n'), graph);
    expect(findings.map((finding) => finding.problem)).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((i) => `Problem ${i}`));
    expect(text).toBe('');
  });
});

describe('findingsPayload', () => {
  it('numbers the findings with names and no ids', () => {
    expect(
      findingsPayload('Two problems.', [
        { elementId: 'task_review', name: 'Review', problem: 'No reject path.', fix: 'Add one.' },
        { problem: 'No end.', fix: 'Add an end.' },
      ]),
    ).toBe('Two problems.\n1. Review: No reject path. Fix: Add one.\n2. No end. Fix: Add an end.');
  });
});
