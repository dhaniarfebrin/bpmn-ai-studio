import { describe, expect, it } from 'vitest';
import { ModelFormatError, parseRichGraph, schemaIssueLines } from './richGraphParse';

const graphJson = (id: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    version: 1,
    description: 'Test',
    meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: 'x', editHistory: [] },
    process: { id: 'p', name: 'P', kind: 'process' },
    elements: [{ id, type: 'bpmn:Task', name: 'T' }],
    flows: [],
    ...extra,
  });

const strict = {};

describe('parseRichGraph strictIds', () => {
  it.each(['t1" camunda:class="x', 'task 1', '1st', 'a<b', 'a:b', ''])('rejects the id %j', (id) => {
    expect(() => parseRichGraph(graphJson(id), undefined, strict)).toThrow(ModelFormatError);
  });

  it('names the failing path for the retry hint', () => {
    try {
      parseRichGraph(graphJson('task 1'), undefined, strict);
      throw new Error('expected a throw');
    } catch (error) {
      expect(schemaIssueLines(error)[0]).toMatch(/^- elements\[0\]\.id: must be a valid XML name/);
    }
  });

  it('checks flows, lanes and pools too', () => {
    const flows = [{ id: 'f 1', from: 'a', to: 'a' }];
    expect(() => parseRichGraph(graphJson('a', { flows }), undefined, strict)).toThrow(ModelFormatError);
    const lanes = [{ id: 'l 1', name: 'L', order: 0 }];
    expect(() => parseRichGraph(graphJson('a', { lanes }), undefined, strict)).toThrow(ModelFormatError);
    const pools = [{ id: 'p 1', name: 'P' }];
    expect(() => parseRichGraph(graphJson('a', { pools }), undefined, strict)).toThrow(ModelFormatError);
  });

  it('accepts valid XML names, including non-ASCII letters', () => {
    for (const id of ['t1', '_x', 'Task.a-b_9', 'Tugas_ä']) {
      expect(parseRichGraph(graphJson(id), undefined, strict).elements[0].id).toBe(id);
    }
  });

  it('lets an id of the graph being edited through', () => {
    const known = new Set(['task 1']);
    expect(parseRichGraph(graphJson('task 1'), undefined, { known }).elements[0].id).toBe('task 1');
  });

  it('stays lenient without strictIds', () => {
    expect(parseRichGraph(graphJson('task 1')).elements[0].id).toBe('task 1');
  });

  it.each(['messages', 'signals', 'errors', 'escalations'])('checks the ids of %s', (key) => {
    const extra = { [key]: [{ id: 'bad id', name: 'N' }] };
    expect(() => parseRichGraph(graphJson('a', extra), undefined, strict)).toThrow(ModelFormatError);
    expect(parseRichGraph(graphJson('a', { [key]: [{ id: 'ok_id', name: 'N' }] }), undefined, strict).elements).toHaveLength(1);
  });
});
