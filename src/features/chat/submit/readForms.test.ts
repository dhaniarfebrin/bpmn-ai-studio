import { describe, expect, it } from 'vitest';
import { createFormSpec } from '@/lib/forms/formSpec';
import type { RichGraph } from '@/lib/richGraphSchema';
import { field } from '@/lib/forms/testUtils';
import { readForms } from './readForms';

const graph: RichGraph = {
  version: 1,
  description: 'Process',
  meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: '', editHistory: [] },
  process: { id: 'process_1', name: 'Process', kind: 'process' },
  elements: [
    { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
    { id: 'task_review', type: 'bpmn:UserTask', name: 'Review' },
    { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
  ],
  flows: [
    { id: 'flow_1', from: 'start', to: 'task_review', kind: 'sequence' },
    { id: 'flow_2', from: 'task_review', to: 'end', kind: 'sequence' },
  ],
};
const stored = { task_review: createFormSpec('task_review', { fields: [field('email', { label: 'Email' })] }) };

describe('readForms', () => {
  it('is nothing while the workspace is closed or the task is not in the diagram', () => {
    expect(readForms(graph, stored, null)).toBeUndefined();
    expect(readForms(null, stored, { openTaskId: 'task_review', fieldIds: [] })).toBeUndefined();
    expect(readForms(graph, stored, { openTaskId: 'gone', fieldIds: [] })).toBeUndefined();
  });

  it('gives the open task and the picked fields as chip labels, dropping ids the form does not have', () => {
    expect(readForms(graph, stored, { openTaskId: 'task_review', fieldIds: ['id_email', 'id_gone'] })).toEqual({
      openTaskId: 'task_review',
      fieldIds: ['id_email'],
      fieldLabels: ['Email · Review'],
    });
  });
});
