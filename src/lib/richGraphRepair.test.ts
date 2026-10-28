import { describe, expect, it } from 'vitest';
import { repairRichGraphJson } from './richGraphRepair';
import { RichGraph } from './richGraphSchema';

const graph = (elements: unknown[], flows: unknown[] = []) => ({
  version: 1,
  description: 'Test',
  meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: 'x', editHistory: [] },
  process: { id: 'p', name: 'P', kind: 'process' },
  elements,
  flows,
});

const timerEvent = (timer: unknown) => ({
  id: 'wait',
  type: 'bpmn:IntermediateCatchEvent',
  name: 'Wait',
  eventDefinition: 'timer',
  timer,
});

const repairedElement = (element: unknown, index = 0) =>
  (repairRichGraphJson(graph([element])).value as { elements: Record<string, unknown>[] }).elements[index];

describe('repairRichGraphJson', () => {
  it('turns the live-run timer string into a timer object and records it', () => {
    const elements = Array.from({ length: 8 }, (_, i) => ({ id: `t${i}`, type: 'bpmn:Task', name: `T${i}` }));
    const input = graph([...elements, timerEvent('PT30M')]);
    const { value, repairs } = repairRichGraphJson(input);
    expect((value as { elements: { timer: unknown }[] }).elements[8].timer).toEqual({
      type: 'duration',
      value: 'PT30M',
    });
    expect(repairs).toEqual([expect.stringContaining('elements[8].timer')]);
    expect(RichGraph.safeParse(value).success).toBe(true);
  });

  it.each([
    ['P1D', 'duration'],
    ['PT1H', 'duration'],
    ['R3/PT10M', 'cycle'],
    ['R/P1D', 'cycle'],
    ['2026-11-01T09:00:00Z', 'date'],
    ['2026-11-01', 'date'],
  ])('reads timer string %s as %s', (text, type) => {
    expect(repairedElement(timerEvent(text)).timer).toEqual({ type, value: text });
  });

  it('leaves a timer string it cannot place for the schema to reject', () => {
    const { value, repairs } = repairRichGraphJson(graph([timerEvent('sometime tomorrow')]));
    expect((value as { elements: { timer: unknown }[] }).elements[0].timer).toBe('sometime tomorrow');
    expect(repairs).toEqual([]);
    expect(RichGraph.safeParse(value).success).toBe(false);
  });

  it('fills a missing timer type from the value, and fixes the case of a given one', () => {
    expect(repairedElement(timerEvent({ value: 'PT5M' })).timer).toEqual({ type: 'duration', value: 'PT5M' });
    expect(repairedElement(timerEvent({ type: 'Cycle', value: 'R2/PT1H' })).timer).toEqual({
      type: 'cycle',
      value: 'R2/PT1H',
    });
  });

  it('keeps a valid timer type even when the value looks different', () => {
    const timer = { type: 'date', value: 'PT5M' };
    expect(repairedElement(timerEvent(timer)).timer).toEqual(timer);
  });

  it('never invents a timer value', () => {
    expect(repairedElement(timerEvent({ type: 'duration' })).timer).toEqual({ type: 'duration' });
  });

  it('drops null fields anywhere except inside attributes.custom', () => {
    const element = {
      id: 'a',
      type: 'bpmn:Task',
      name: 'A',
      laneId: null,
      timer: null,
      attributes: { assignee: null, duration: '1h', custom: { keep: null } },
    };
    const { value, repairs } = repairRichGraphJson({ ...graph([element]), lanes: null });
    const out = value as { lanes?: unknown; elements: Record<string, unknown>[] };
    expect(out).not.toHaveProperty('lanes');
    expect(out.elements[0]).toEqual({
      id: 'a',
      type: 'bpmn:Task',
      name: 'A',
      attributes: { duration: '1h', custom: { keep: null } },
    });
    expect(repairs).toHaveLength(4);
    expect(RichGraph.safeParse(value).success).toBe(true);
  });

  it('leaves null inside arrays alone', () => {
    const element = { id: 'a', type: 'bpmn:Task', name: 'A', attributes: { inputs: [null] } };
    expect(repairedElement(element).attributes).toEqual({ inputs: [null] });
  });

  it('fixes enum case and a missing bpmn: prefix', () => {
    const out = repairedElement({ ...timerEvent({ type: 'duration', value: 'PT1H' }), type: 'IntermediateCatchEvent', eventDefinition: 'Timer' });
    expect(out.type).toBe('bpmn:IntermediateCatchEvent');
    expect(out.eventDefinition).toBe('timer');
    expect(repairedElement({ id: 'a', type: 'bpmn:usertask', name: 'A' }).type).toBe('bpmn:UserTask');
    const flows = (
      repairRichGraphJson(graph([], [{ id: 'f', from: 'a', to: 'b', kind: 'Message' }])).value as {
        flows: { kind: string }[];
      }
    ).flows;
    expect(flows[0].kind).toBe('message');
  });

  it('leaves an unknown enum value for the schema to reject', () => {
    expect(repairedElement({ id: 'a', type: 'bpmn:Foo', name: 'A' }).type).toBe('bpmn:Foo');
  });

  it('returns valid input unchanged, without mutating it', () => {
    const input = graph([{ id: 'a', type: 'bpmn:Task', name: 'A' }]);
    const copy = structuredClone(input);
    const { value, repairs } = repairRichGraphJson(input);
    expect(value).toEqual(copy);
    expect(repairs).toEqual([]);
    const dirty = graph([timerEvent('PT1H')]);
    const dirtyCopy = structuredClone(dirty);
    repairRichGraphJson(dirty);
    expect(dirty).toEqual(dirtyCopy);
  });

  it('passes non-objects through', () => {
    expect(repairRichGraphJson('x')).toEqual({ value: 'x', repairs: [] });
    expect(repairRichGraphJson(null)).toEqual({ value: null, repairs: [] });
  });
});
