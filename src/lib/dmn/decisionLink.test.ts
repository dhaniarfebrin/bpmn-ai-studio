import { describe, expect, it } from 'vitest';
import { buildDiagramXml } from '@/features/bpmn/canvasSync';
import { importBpmnXml } from '../bpmnImport';
import type { ExecutionTarget } from '../bpmnModdle';
import { fillPlaceholders, MARKER, placeholderItems, stripPlaceholders } from '../enginePlaceholders';
import { hasEngineData, targetSwitchBlock, withTarget } from '../engineTarget';
import type { RichGraph, RichGraphElement } from '../richGraphSchema';
import {
  convertLinksForTarget,
  defaultResultVariable,
  multiOutputResult,
  type LinkableDecision,
  linkDecision,
  linkIssues,
  mapDecisionResult,
  readLink,
  STUDIO_NAMESPACE,
  unlinkDecision,
} from './decisionLink';

const now = '2026-01-01T00:00:00.000Z';

function graphOf(target: ExecutionTarget, brt: Partial<RichGraphElement> = {}): RichGraph {
  return withTarget(
    {
      version: 1,
      description: 'd',
      meta: { createdAt: now, updatedAt: now, originalPrompt: '', editHistory: [] },
      process: { id: 'Process_1', name: 'P', kind: 'process' },
      elements: [
        { id: 'S', type: 'bpmn:StartEvent', name: 'S' },
        { id: 'B', type: 'bpmn:BusinessRuleTask', name: 'Pick dish', ...brt },
        { id: 'T', type: 'bpmn:ServiceTask', name: 'Pay' },
        { id: 'E', type: 'bpmn:EndEvent', name: 'E' },
      ],
      flows: [
        { id: 'f1', from: 'S', to: 'B', kind: 'sequence' },
        { id: 'f2', from: 'B', to: 'T', kind: 'sequence' },
        { id: 'f3', from: 'T', to: 'E', kind: 'sequence' },
      ],
    },
    target,
  );
}

const brtOf = (graph: RichGraph) => graph.elements.find((e) => e.id === 'B') as RichGraphElement;
const link = (graph: RichGraph, input: Parameters<typeof linkDecision>[2], options?: Parameters<typeof linkDecision>[3]) => {
  const result = linkDecision(graph, 'B', input, options);
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  return result.graph;
};

const dish: LinkableDecision = {
  id: 'dish',
  name: 'Dish',
  table: { hitPolicy: 'UNIQUE', outputs: [{ name: 'desired Dish', label: 'Dish' }] },
};

describe('mapDecisionResult', () => {
  it.each([
    ['UNIQUE', 1, undefined, 'singleEntry'],
    ['FIRST', 1, undefined, 'singleEntry'],
    ['ANY', 1, undefined, 'singleEntry'],
    [undefined, 1, undefined, 'singleEntry'],
    ['UNIQUE', 2, undefined, 'singleResult'],
    ['FIRST', 3, undefined, 'singleResult'],
    ['ANY', 2, undefined, 'singleResult'],
    ['COLLECT', 1, 'SUM', 'singleEntry'],
    ['COLLECT', 1, undefined, 'collectEntries'],
    ['RULE ORDER', 1, undefined, 'collectEntries'],
    ['COLLECT', 2, undefined, 'resultList'],
    ['COLLECT', 2, 'SUM', 'resultList'],
    ['RULE ORDER', 2, undefined, 'resultList'],
    ['OUTPUT ORDER', 1, undefined, 'resultList'],
    ['PRIORITY', 2, undefined, 'resultList'],
  ] as const)('%s with %i output(s) and aggregation %s -> %s', (hitPolicy, outputs, aggregation, expected) => {
    expect(mapDecisionResult(hitPolicy, outputs, aggregation)).toBe(expected);
  });

  it('takes the outputs as a list too, and a lower-case policy', () => {
    expect(mapDecisionResult('unique', [{}, {}])).toBe('singleResult');
  });
});

describe('defaultResultVariable', () => {
  it('is the first output name in camelCase, else its label, else the literal variable, else the id', () => {
    expect(defaultResultVariable(dish)).toBe('desiredDish');
    expect(defaultResultVariable({ id: 'd', table: { outputs: [{ label: 'Risk class' }] } })).toBe('riskClass');
    expect(defaultResultVariable({ id: 'd', literal: { variable: 'total' } })).toBe('total');
    expect(defaultResultVariable({ id: 'd', table: { outputs: [{}] } })).toBe('d');
    expect(defaultResultVariable({ id: 'd' })).toBe('d');
    expect(defaultResultVariable({ id: 'd', table: { outputs: [{ name: '2nd try' }] } })).toBe('_2ndTry');
  });

  it('is the decision name in camelCase, else the id, when the table has several outputs', () => {
    const two = [{ name: 'tier' }, { name: 'limit' }];
    expect(defaultResultVariable({ id: 'd', name: 'Credit offer', table: { outputs: two } })).toBe('creditOffer');
    expect(defaultResultVariable({ id: 'd', name: '  ', table: { outputs: two } })).toBe('d');
    expect(defaultResultVariable({ id: 'd', table: { outputs: two } })).toBe('d');
    expect(defaultResultVariable({ id: 'd', name: 'Risk', table: { outputs: [{ name: 'tier' }] } })).toBe('tier');
  });
});

describe('multiOutputResult', () => {
  const outputs = [{ name: 'tier' }, { label: 'Limit' }, {}];
  it('names the outputs and says whether the variable holds one map or a list', () => {
    expect(multiOutputResult({ id: 'd', table: { hitPolicy: 'UNIQUE', outputs } })).toEqual({ list: false, outputs: ['tier', 'Limit', '#3'] });
    expect(multiOutputResult({ id: 'd', table: { outputs } })?.list).toBe(false);
    expect(multiOutputResult({ id: 'd', table: { hitPolicy: 'PRIORITY', outputs } })?.list).toBe(false);
    expect(multiOutputResult({ id: 'd', table: { hitPolicy: 'COLLECT', outputs } })?.list).toBe(true);
    expect(multiOutputResult({ id: 'd', table: { hitPolicy: 'OUTPUT ORDER', outputs } })?.list).toBe(true);
  });

  it('is undefined for one output, a literal or no decision', () => {
    expect(multiOutputResult({ id: 'd', table: { outputs: [{ name: 'a' }] } })).toBeUndefined();
    expect(multiOutputResult({ id: 'd', literal: { variable: 'x' } })).toBeUndefined();
    expect(multiOutputResult(undefined)).toBeUndefined();
  });
});

describe('plain BPMN', () => {
  it('writes studio:decisionRef and declares the namespace; no engine data', () => {
    const graph = link(graphOf('none'), { decisionId: 'dish', resultVariable: 'ignored', mapping: 'ignored' });
    expect(brtOf(graph).ext).toEqual({ attrs: { 'studio:decisionRef': 'dish' } });
    expect(graph.docAttrs?.namespaces).toEqual({ studio: STUDIO_NAMESPACE });
    expect(readLink(brtOf(graph), 'none')).toEqual({ decisionId: 'dish' });
    expect(hasEngineData(graph)).toBe(false);
  });

  it('survives export and import', async () => {
    const graph = link(graphOf('none'), { decisionId: 'dish' });
    const { xml } = await buildDiagramXml(graph);
    expect(xml).toContain('studio:decisionRef="dish"');
    expect(xml).toContain(`xmlns:studio="${STUDIO_NAMESPACE}"`);
    const imported = await importBpmnXml(xml);
    expect(readLink(brtOf(imported.graph), 'none')).toEqual({ decisionId: 'dish' });
  });

  it('unlink removes the attribute and the namespace when nothing else uses it', () => {
    const unlinked = unlinkDecision(link(graphOf('none'), { decisionId: 'dish' }), 'B');
    expect(brtOf(unlinked).ext).toBeUndefined();
    expect(unlinked.docAttrs).toBeUndefined();
  });

  it('unlink keeps the namespace while another element still has a link, and other document attributes', () => {
    const base = graphOf('none');
    const withSecond: RichGraph = {
      ...base,
      docAttrs: { attrs: { exporter: 'x' } },
      elements: [...base.elements, { id: 'B2', type: 'bpmn:BusinessRuleTask', name: 'Second' }],
    };
    const twice = linkDecision(link(withSecond, { decisionId: 'a' }), 'B2', { decisionId: 'b' });
    if (!twice.ok) throw new Error(twice.reason);
    const one = unlinkDecision(twice.graph, 'B');
    expect(one.docAttrs?.namespaces).toEqual({ studio: STUDIO_NAMESPACE });
    const none = unlinkDecision(one, 'B2');
    expect(none.docAttrs).toEqual({ attrs: { exporter: 'x' } });
  });
});

describe('Camunda 7', () => {
  it('writes decisionRef, resultVariable, mapDecisionResult and decisionRefBinding', () => {
    const graph = link(graphOf('c7'), { decisionId: 'dish', decision: dish });
    expect(brtOf(graph).ext?.props).toEqual({
      'camunda:decisionRef': 'dish',
      'camunda:decisionRefBinding': 'latest',
      'camunda:resultVariable': 'desiredDish',
      'camunda:mapDecisionResult': 'singleEntry',
    });
    expect(readLink(brtOf(graph), 'c7')).toEqual({
      decisionId: 'dish',
      resultVariable: 'desiredDish',
      mapping: 'singleEntry',
      binding: 'latest',
    });
    expect(graph.docAttrs?.namespaces?.studio).toBeUndefined();
  });

  it('an explicit result variable and mapping win over the ones derived from the decision', () => {
    const graph = link(graphOf('c7'), { decisionId: 'dish', decision: dish, resultVariable: 'mine', mapping: 'resultList' });
    expect(readLink(brtOf(graph), 'c7')).toMatchObject({ resultVariable: 'mine', mapping: 'resultList' });
  });

  it('without a decision only the reference and the binding are written', () => {
    const graph = link(graphOf('c7'), { decisionId: 'dish' });
    expect(brtOf(graph).ext?.props).toEqual({ 'camunda:decisionRef': 'dish', 'camunda:decisionRefBinding': 'latest' });
  });

  it('relinking keeps the binding of the user and the result variable, recomputes the mapping', () => {
    const first = link(graphOf('c7'), { decisionId: 'dish', decision: dish });
    const edited: RichGraph = {
      ...first,
      elements: first.elements.map((e) =>
        e.id === 'B' ? { ...e, ext: { props: { ...e.ext?.props, 'camunda:decisionRefBinding': 'version', 'camunda:resultVariable': 'mine' } } } : e,
      ),
    };
    const wide: LinkableDecision = { id: 'other', table: { hitPolicy: 'COLLECT', outputs: [{ name: 'a' }] } };
    const again = link(edited, { decisionId: 'other', decision: wide });
    expect(readLink(brtOf(again), 'c7')).toEqual({
      decisionId: 'other',
      resultVariable: 'mine',
      mapping: 'collectEntries',
      binding: 'version',
    });
  });

  it('the placeholder expression the app filled in is removed with its marker, and the link is not a placeholder', () => {
    const filled = fillPlaceholders(graphOf('c7')).graph;
    expect(placeholderItems(filled).map((i) => i.id)).toContain('B');
    const graph = link(filled, { decisionId: 'dish', decision: dish });
    expect(brtOf(graph).ext?.props?.['camunda:expression']).toBeUndefined();
    expect(JSON.stringify(brtOf(graph).ext)).not.toContain(MARKER);
    expect(placeholderItems(graph).map((i) => i.id)).not.toContain('B');
    // Filling again leaves the linked task alone.
    expect(fillPlaceholders(graph).graph.elements.find((e) => e.id === 'B')).toEqual(brtOf(graph));
  });

  it('a class or delegate of the user is refused, replaced only on request', () => {
    const own = graphOf('c7', { ext: { props: { 'camunda:class': 'com.acme.Do' } } });
    expect(linkDecision(own, 'B', { decisionId: 'dish' })).toEqual({ ok: false, reason: 'has-implementation' });
    const replaced = link(own, { decisionId: 'dish' }, { replaceImplementation: true });
    expect(brtOf(replaced).ext?.props?.['camunda:class']).toBeUndefined();
    expect(readLink(brtOf(replaced), 'c7')?.decisionId).toBe('dish');
  });

  it('unlink removes the four attributes and leaves the rest', () => {
    const graph = link(graphOf('c7', { ext: { props: { 'camunda:asyncBefore': true } } }), { decisionId: 'dish', decision: dish });
    expect(brtOf(unlinkDecision(graph, 'B')).ext).toEqual({ props: { 'camunda:asyncBefore': true } });
  });

  it('round-trips through export and import', async () => {
    const graph = link(fillPlaceholders(graphOf('c7')).graph, { decisionId: 'dish', decision: dish });
    const { xml } = await buildDiagramXml(graph);
    expect(xml).toContain('camunda:decisionRef="dish"');
    const imported = await importBpmnXml(xml);
    expect(readLink(brtOf(imported.graph), 'c7')).toMatchObject({ decisionId: 'dish', resultVariable: 'desiredDish' });
  });
});

describe('Camunda 8', () => {
  it('writes zeebe:calledDecision with the decision id and the result variable', () => {
    const graph = link(graphOf('c8'), { decisionId: 'dish', decision: dish });
    expect(brtOf(graph).ext?.extensions).toEqual([{ $type: 'zeebe:CalledDecision', decisionId: 'dish', resultVariable: 'desiredDish' }]);
    expect(readLink(brtOf(graph), 'c8')).toEqual({ decisionId: 'dish', resultVariable: 'desiredDish' });
  });

  it('the result variable is required by the engine: the decision id stands in when nothing else is known', () => {
    const graph = link(graphOf('c8'), { decisionId: 'dish' });
    expect(readLink(brtOf(graph), 'c8')).toEqual({ decisionId: 'dish', resultVariable: 'dish' });
  });

  it('the job placeholder is removed, no job is left beside the called decision', () => {
    const filled = fillPlaceholders(graphOf('c8')).graph;
    expect(brtOf(filled).ext?.extensions).toContainEqual({ $type: 'zeebe:TaskDefinition', type: 'placeholder' });
    const graph = link(filled, { decisionId: 'dish', decision: dish });
    expect(brtOf(graph).ext?.extensions).toEqual([{ $type: 'zeebe:CalledDecision', decisionId: 'dish', resultVariable: 'desiredDish' }]);
    expect(JSON.stringify(brtOf(graph).ext)).not.toContain(MARKER);
    expect(placeholderItems(graph).map((i) => i.id)).not.toContain('B');
    expect(fillPlaceholders(graph).graph.elements.find((e) => e.id === 'B')).toEqual(brtOf(graph));
  });

  it('the placeholder called decision is not a link, and linking over it drops its placeholder tokens', () => {
    const filled = fillPlaceholders(graphOf('c8', { ext: { extensions: [{ $type: 'zeebe:CalledDecision' }] } })).graph;
    expect(brtOf(filled).ext?.extensions).toContainEqual({
      $type: 'zeebe:CalledDecision',
      decisionId: 'placeholder',
      resultVariable: 'placeholderResult',
    });
    expect(readLink(brtOf(filled), 'c8')).toBeUndefined();
    const graph = link(filled, { decisionId: 'dish', decision: dish });
    expect(brtOf(graph).ext?.extensions).toEqual([{ $type: 'zeebe:CalledDecision', decisionId: 'dish', resultVariable: 'desiredDish' }]);
    expect(placeholderItems(graph).map((i) => i.id)).not.toContain('B');
  });

  it('a job type of the user is refused, replaced only on request', () => {
    const own = graphOf('c8', { ext: { extensions: [{ $type: 'zeebe:TaskDefinition', type: 'pay' }] } });
    expect(linkDecision(own, 'B', { decisionId: 'dish' })).toEqual({ ok: false, reason: 'has-implementation' });
    const replaced = link(own, { decisionId: 'dish' }, { replaceImplementation: true });
    expect(brtOf(replaced).ext?.extensions).toEqual([{ $type: 'zeebe:CalledDecision', decisionId: 'dish', resultVariable: 'dish' }]);
  });

  it('stripPlaceholders leaves the link alone', () => {
    const graph = link(fillPlaceholders(graphOf('c8')).graph, { decisionId: 'dish', decision: dish });
    expect(readLink(brtOf(stripPlaceholders(graph)), 'c8')).toEqual({ decisionId: 'dish', resultVariable: 'desiredDish' });
  });

  it('unlink drops the called decision', () => {
    const graph = link(graphOf('c8'), { decisionId: 'dish' });
    expect(brtOf(unlinkDecision(graph, 'B')).ext).toBeUndefined();
  });

  it('round-trips through export and import', async () => {
    const graph = link(fillPlaceholders(graphOf('c8')).graph, { decisionId: 'dish', decision: dish });
    const { xml } = await buildDiagramXml(graph);
    expect(xml).toContain('<zeebe:calledDecision decisionId="dish" resultVariable="desiredDish"');
    const imported = await importBpmnXml(xml);
    expect(readLink(brtOf(imported.graph), 'c8')).toEqual({ decisionId: 'dish', resultVariable: 'desiredDish' });
  });
});

describe('refusals', () => {
  it('only a Business Rule Task, only one that exists', () => {
    expect(linkDecision(graphOf('c7'), 'T', { decisionId: 'dish' })).toEqual({ ok: false, reason: 'not-business-rule-task' });
    expect(linkDecision(graphOf('c7'), 'nope', { decisionId: 'dish' })).toEqual({ ok: false, reason: 'not-found' });
  });

  it('unlinking something unlinked returns the graph itself', () => {
    const graph = graphOf('c8');
    expect(unlinkDecision(graph, 'B')).toBe(graph);
    expect(unlinkDecision(graph, 'T')).toBe(graph);
  });

  it('linking does not mutate its input', () => {
    const graph = fillPlaceholders(graphOf('c8')).graph;
    const before = JSON.stringify(graph);
    link(graph, { decisionId: 'dish' });
    expect(JSON.stringify(graph)).toBe(before);
  });
});

describe('convertLinksForTarget', () => {
  it('none -> c7 and c8: the neutral attribute becomes the engine link, the studio attribute and namespace go', () => {
    const plain = link(graphOf('none'), { decisionId: 'dish' });
    const toC7 = convertLinksForTarget(plain, 'none', 'c7', [dish]);
    expect(brtOf(toC7).ext).toEqual({
      props: {
        'camunda:decisionRef': 'dish',
        'camunda:decisionRefBinding': 'latest',
        'camunda:resultVariable': 'desiredDish',
        'camunda:mapDecisionResult': 'singleEntry',
      },
    });
    expect(toC7.docAttrs).toBeUndefined();
    const toC8 = convertLinksForTarget(plain, 'none', 'c8', [dish]);
    expect(brtOf(toC8).ext).toEqual({ extensions: [{ $type: 'zeebe:CalledDecision', decisionId: 'dish', resultVariable: 'desiredDish' }] });
  });

  it('then withTarget and fillPlaceholders give a diagram that deploys: no job placeholder on the linked task', () => {
    const plain = link(graphOf('none'), { decisionId: 'dish' });
    for (const target of ['c7', 'c8'] as const) {
      const moved = fillPlaceholders(withTarget(convertLinksForTarget(plain, 'none', target, [dish]), target)).graph;
      expect(readLink(brtOf(moved), target)?.decisionId).toBe('dish');
      expect(placeholderItems(moved).map((i) => i.id)).not.toContain('B');
      expect(JSON.stringify(brtOf(moved).ext)).not.toContain('placeholder');
    }
  });

  it('without the decisions only the id moves; c8 still gets the result variable it needs', () => {
    const plain = link(graphOf('none'), { decisionId: 'dish' });
    expect(brtOf(convertLinksForTarget(plain, 'none', 'c7')).ext?.props).toEqual({
      'camunda:decisionRef': 'dish',
      'camunda:decisionRefBinding': 'latest',
    });
    expect(readLink(brtOf(convertLinksForTarget(plain, 'none', 'c8')), 'c8')).toEqual({ decisionId: 'dish', resultVariable: 'dish' });
  });

  it('engine -> none keeps only the decision id', () => {
    for (const target of ['c7', 'c8'] as const) {
      const engine = link(graphOf(target), { decisionId: 'dish', decision: dish });
      const plain = convertLinksForTarget(engine, target, 'none');
      expect(brtOf(plain).ext).toEqual({ attrs: { 'studio:decisionRef': 'dish' } });
      expect(plain.docAttrs?.namespaces?.studio).toBe(STUDIO_NAMESPACE);
    }
  });

  it('c7 <-> c8 carries the id and the result variable; the mapping is c7 only', () => {
    const c7 = link(graphOf('c7'), { decisionId: 'dish', decision: dish });
    const c8 = convertLinksForTarget(c7, 'c7', 'c8');
    expect(readLink(brtOf(c8), 'c8')).toEqual({ decisionId: 'dish', resultVariable: 'desiredDish' });
    const back = convertLinksForTarget(c8, 'c8', 'c7', [dish]);
    expect(readLink(brtOf(back), 'c7')).toMatchObject({ decisionId: 'dish', resultVariable: 'desiredDish', mapping: 'singleEntry' });
  });

  it('leaves tasks without a link, other elements and the same target alone', () => {
    const plain = link(graphOf('none'), { decisionId: 'dish' });
    const converted = convertLinksForTarget(plain, 'none', 'c7');
    expect(converted.elements.find((e) => e.id === 'T')).toEqual(plain.elements.find((e) => e.id === 'T'));
    expect(convertLinksForTarget(plain, 'none', 'none')).toBe(plain);
    const unlinked = graphOf('none');
    expect(convertLinksForTarget(unlinked, 'none', 'c8').elements).toEqual(unlinked.elements);
  });
});

describe('targetSwitchBlock with a linked task', () => {
  it('c8 -> none and c7 -> none are blocked while the link stands, free after unlink', () => {
    for (const target of ['c7', 'c8'] as const) {
      const linked = link(graphOf(target), { decisionId: 'dish', decision: dish });
      expect(targetSwitchBlock(linked, 'none')).toBe('has-engine-data');
      expect(targetSwitchBlock(unlinkDecision(linked, 'B'), 'none')).toBeNull();
    }
  });

  it('a plain link never blocks the move to an engine', () => {
    const plain = link(graphOf('none'), { decisionId: 'dish' });
    expect(targetSwitchBlock(plain, 'c7')).toBeNull();
    expect(targetSwitchBlock(plain, 'c8')).toBeNull();
  });
});

describe('linkIssues', () => {
  const decisions = [{ id: 'dish' }];

  it('a link to a decision that is there has no issue', () => {
    for (const target of ['none', 'c7', 'c8'] as const) {
      expect(linkIssues(link(graphOf(target), { decisionId: 'dish' }), decisions)).toEqual([]);
    }
  });

  it('a link to a missing decision is dangling, on every target', () => {
    for (const target of ['none', 'c7', 'c8'] as const) {
      expect(linkIssues(link(graphOf(target), { decisionId: 'gone' }), decisions)).toEqual([
        { code: 'dangling', elementId: 'B', name: 'Pick dish', decisionId: 'gone' },
      ]);
    }
  });

  it('a reference computed at run time is not matched', () => {
    const graph = graphOf('c7', { ext: { props: { 'camunda:decisionRef': '${which}' } } });
    expect(linkIssues(graph, decisions)).toEqual([]);
  });

  it('on an engine, a task with no link or only the placeholder is unlinked; plain BPMN has no such issue', () => {
    expect(linkIssues(graphOf('none'), decisions)).toEqual([]);
    for (const target of ['c7', 'c8'] as const) {
      const unlinked = [{ code: 'unlinked', elementId: 'B', name: 'Pick dish' }];
      expect(linkIssues(graphOf(target), decisions)).toEqual(unlinked);
      expect(linkIssues(fillPlaceholders(graphOf(target)).graph, decisions)).toEqual(unlinked);
    }
    const filledDecision = fillPlaceholders(graphOf('c8', { ext: { extensions: [{ $type: 'zeebe:CalledDecision' }] } })).graph;
    expect(linkIssues(filledDecision, decisions)).toEqual([{ code: 'unlinked', elementId: 'B', name: 'Pick dish' }]);
  });

  it('a task with an implementation of its own is not unlinked', () => {
    expect(linkIssues(graphOf('c7', { ext: { props: { 'camunda:class': 'com.acme.Do' } } }), decisions)).toEqual([]);
    expect(linkIssues(graphOf('c8', { ext: { extensions: [{ $type: 'zeebe:TaskDefinition', type: 'pay' }] } }), decisions)).toEqual([]);
  });

  it('uses the id when the task has no name; other task types are ignored', () => {
    const graph = graphOf('c7', { name: ' ' });
    expect(linkIssues(graph, decisions)).toEqual([{ code: 'unlinked', elementId: 'B', name: 'B' }]);
  });
});
