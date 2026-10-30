import { beforeAll, describe, expect, it, vi } from 'vitest';
import BpmnModeler from 'bpmn-js/lib/Modeler';
// @ts-expect-error - untyped package
import RawCloudBehaviors from 'camunda-bpmn-js-behaviors/lib/camunda-cloud';
import { applyGraphOps } from '@/lib/applyGraphOps';
import { semanticMismatches } from '@/lib/applyVerify';
import { decorate } from '@/lib/bpmnDecorate';
import { importBpmnXml } from '@/lib/bpmnImport';
import { moddleExtensionsFor, type ExecutionTarget } from '@/lib/bpmnModdle';
import { diffGraphs } from '@/lib/graphDiff';
import { graphToXml } from '@/lib/graphToXml';
import { normalizeRichGraph } from '@/lib/richGraphNormalize';
import type { RichGraph } from '@/lib/richGraphSchema';
import { richGraphToRenderGraph } from '@/lib/richGraphToRender';
import { behaviorsFor, BEHAVIORS_GATE } from './engineBehaviors';
import { stubSvg, stubTextModule } from './testing/svgStubs';

vi.mock('@/lib/diagnostics', () => ({ recordDiagnostic: () => {} }));
beforeAll(stubSvg);

const fixtures = import.meta.glob<string>('../../lib/fixtures/camunda/c8/*.bpmn', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const fixture = (name: string) => Object.entries(fixtures).find(([path]) => path.endsWith(`/${name}`))?.[1] as string;

const render = async (graph: RichGraph) => {
  const normalized = normalizeRichGraph(graph).graph;
  return (await decorate(graphToXml(richGraphToRenderGraph(normalized)), normalized)).xml;
};

async function canvas(target: ExecutionTarget, xml: string, behaviors: 'gated' | 'raw') {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const modeler = new BpmnModeler({
    container,
    additionalModules: [stubTextModule, ...(behaviors === 'gated' ? behaviorsFor(target) : [RawCloudBehaviors])],
    moddleExtensions: moddleExtensionsFor(target),
  });
  await modeler.importXML(xml);
  return modeler;
}

// The same incremental create as the app does on an AI edit: the diagram without the steps that
// carry engine data, then those steps added. Returns what the apply did and what the canvas holds.
async function createSteps(name: string, behaviors: 'gated' | 'raw') {
  const next = (await importBpmnXml(fixture(name), name)).graph;
  const engine = new Set(next.elements.filter((e) => JSON.stringify(e.ext ?? {}).includes('zeebe:')).map((e) => e.id));
  const prev: RichGraph = {
    ...next,
    elements: next.elements.filter((e) => !engine.has(e.id)),
    flows: next.flows.filter((f) => !engine.has(f.from) && !engine.has(f.to)),
  };
  const { ops } = diffGraphs(prev, next);
  const modeler = await canvas('c8', await render(prev), behaviors);
  const applied = await applyGraphOps(modeler, prev, next, ops, await render(next));
  const { xml } = await modeler.saveXML({ format: true });
  return { applied, ops, mismatches: applied ? await semanticMismatches(xml as string, next) : ['(not applied)'], modeler };
}

describe('engine behaviors during an incremental apply (G20)', () => {
  // These two fixtures are the ones whose created steps the Camunda 8 behaviors rewrite
  // (send-email loses extension elements, user-task-form-definition gains one).
  it.each(['send-email.bpmn', 'user-task-form-definition.bpmn'])(
    'the raw behaviors change the engine data of %s, and the verification sees it',
    async (name) => {
      const { applied, mismatches } = await createSteps(name, 'raw');
      // Either the apply refuses, or the digest names the owner that differs: both end in a full render.
      expect(applied ? mismatches.some((m) => m.startsWith('engine data ')) : true).toBe(true);
    },
  );

  it.each(['send-email.bpmn', 'user-task-form-definition.bpmn', 'simple.bpmn', 'multi-instance.bpmn'])(
    'with the gate suspended %s applies in place and matches the graph',
    async (name) => {
      const { applied, mismatches } = await createSteps(name, 'gated');
      expect(applied).toBe(true);
      expect(mismatches).toEqual([]);
    },
  );

  it('the gate is released afterwards, so the behaviors work for the user again', async () => {
    const { modeler } = await createSteps('simple.bpmn', 'gated');
    const gate = modeler.get<{ suspended: boolean }>(BEHAVIORS_GATE);
    expect(gate.suspended).toBe(false);
  });

  it('the gate is released when the apply is refused', async () => {
    const name = 'send-email.bpmn';
    const next = (await importBpmnXml(fixture(name), name)).graph;
    const modeler = await canvas('c8', await render(next), 'gated');
    const gate = modeler.get<{ suspended: boolean }>(BEHAVIORS_GATE);
    const unknown = { kind: 'create-element', element: { id: 'X', type: 'bpmn:Task', name: 'X', attachedTo: 'missing', cancelActivity: true } } as const;
    await applyGraphOps(modeler, next, next, [unknown], await render(next));
    expect(gate.suspended).toBe(false);
  });

  it('a plain canvas has no gate and the apply is unaffected', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const modeler = new BpmnModeler({ container, additionalModules: [stubTextModule] });
    await modeler.importXML(await render((await importBpmnXml(fixture('simple.bpmn'), 'simple.bpmn')).graph));
    expect(modeler.get(BEHAVIORS_GATE, false)).toBeFalsy();
  });
});
