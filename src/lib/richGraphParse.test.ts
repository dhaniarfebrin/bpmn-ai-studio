import { describe, expect, it, vi } from 'vitest';
import { ModelFormatError, parseRichGraph, schemaIssueLines } from './richGraphParse';

const graphJson = (elements: unknown[]) =>
  JSON.stringify({
    version: 1,
    description: 'Test',
    meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: 'x', editHistory: [] },
    process: { id: 'p', name: 'P', kind: 'process' },
    elements,
    flows: [],
  });

const timerEvent = (timer: unknown) => ({
  id: 'wait',
  type: 'bpmn:IntermediateCatchEvent',
  name: 'Wait',
  eventDefinition: 'timer',
  timer,
});

function failure(text: string): ModelFormatError {
  try {
    parseRichGraph(text);
  } catch (error) {
    if (error instanceof ModelFormatError) return error;
    throw error;
  }
  throw new Error('expected parseRichGraph to throw');
}

describe('parseRichGraph', () => {
  it('repairs a timer written as text and reports the repair', () => {
    const onRepair = vi.fn();
    const graph = parseRichGraph(graphJson([timerEvent('PT30M')]), onRepair);
    expect(graph.elements[0].timer).toEqual({ type: 'duration', value: 'PT30M' });
    expect(onRepair).toHaveBeenCalledWith([expect.stringContaining('elements[0].timer')]);
  });

  it('does not call onRepair when nothing needed repair', () => {
    const onRepair = vi.fn();
    parseRichGraph(graphJson([timerEvent({ type: 'duration', value: 'PT1H' })]), onRepair);
    expect(onRepair).not.toHaveBeenCalled();
  });

  it('throws a ModelFormatError for malformed JSON', () => {
    expect(failure('not json at all')).toBeInstanceOf(ModelFormatError);
  });

  it.each([['an empty answer', ''], ['a refusal in prose', "I'm sorry, I can't help with that."], ['an empty fence', '```\n\n```']])(
    'marks %s as having no JSON at all',
    (_label, text) => {
      const error = failure(text);
      expect(error.noJson).toBe(true);
    },
  );

  it('does not mark broken JSON or a schema mismatch as having no JSON', () => {
    expect(failure('{"version": 1, ').noJson).toBe(false);
    expect(failure(graphJson([timerEvent('sometime tomorrow')])).noJson).toBe(false);
  });

  it('throws a ModelFormatError that keeps the schema details', () => {
    const error = failure(graphJson([timerEvent('sometime tomorrow')]));
    expect(error.message).toContain('invalid_type');
    expect(error.message).toContain('timer');
  });
});

describe('schemaIssueLines', () => {
  it('names the path and the exact timer shape', () => {
    const lines = schemaIssueLines(failure(graphJson([timerEvent('sometime tomorrow')])));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('elements[0].timer');
    expect(lines[0]).toContain('expected object, received string');
    expect(lines[0]).toContain('{"type":"duration"|"date"|"cycle","value":"PT30M"}');
  });

  it('lists the allowed values of a short enum and the type of other fields', () => {
    const lines = schemaIssueLines(
      failure(graphJson([{ id: 'a', type: 'bpmn:Task', name: 'A', eventDefinition: 'ping', laneId: 7 }])),
    );
    expect(lines.some((line) => line.includes('elements[0].eventDefinition') && line.includes('"timer"'))).toBe(true);
    expect(lines.some((line) => line.includes('elements[0].laneId') && line.includes('expected string'))).toBe(true);
  });

  it('keeps a long enum short', () => {
    const [line] = schemaIssueLines(failure(graphJson([{ id: 'a', type: 'bpmn:Foo', name: 'A' }])));
    expect(line).toContain('elements[0].type');
    expect(line.length).toBeLessThan(150);
  });

  it('shows at most five paths and counts the rest', () => {
    const elements = Array.from({ length: 8 }, (_, i) => ({ id: `a${i}`, type: 'bpmn:Task', name: `A${i}`, laneId: i }));
    const lines = schemaIssueLines(failure(graphJson(elements)));
    expect(lines).toHaveLength(6);
    expect(lines[5]).toBe('- (+3 more)');
  });

  it('has nothing to add for malformed JSON or other errors', () => {
    expect(schemaIssueLines(failure('not json at all'))).toEqual([]);
    expect(schemaIssueLines(new Error('boom'))).toEqual([]);
  });
});
