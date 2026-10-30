/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyGraphOps } from './applyGraphOps';
import { importBpmnXml } from './bpmnImport';
import { recordDiagnostic } from './diagnostics';
import { graphToXml } from './graphToXml';
import type { GraphOp } from './graphDiff';
import { normalizeRichGraph } from './richGraphNormalize';
import { richGraphToRenderGraph } from './richGraphToRender';

vi.mock('./diagnostics', () => ({ recordDiagnostic: vi.fn() }));

// Pins the incremental-apply rejection reasons: each case must resolve false, name the
// same diagnostic, and never reach a modeler service.
async function setup() {
  const { graph } = await importBpmnXml(readFileSync('e2e/fixtures/coverage-valid.bpmn', 'utf8'));
  const targetXml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(graph).graph));
  const calls = vi.fn();
  const spy = () => new Proxy({}, { get: (_t, name) => (...args: unknown[]) => calls(name, args) });
  const existing = graph.elements[0];
  const shape = { id: existing.id, x: 0, y: 0, width: 100, height: 80 };
  const services: Record<string, unknown> = {
    elementRegistry: {
      get: (id: string) => (id === existing.id ? shape : undefined),
      getAll: () => [shape],
    },
    canvas: { getRootElement: () => ({}) },
    modeling: spy(),
    elementFactory: { createShape: calls },
    bpmnFactory: { create: calls },
    moddleCopy: { copyElement: calls },
    bpmnReplace: { replaceElement: calls },
    commandStack: { clear: calls },
  };
  const modeler = { get: (name: string) => services[name] };
  return { graph, targetXml, calls, modeler, id: existing.id };
}

describe('applyGraphOps rejection paths', () => {
  beforeEach(() => vi.mocked(recordDiagnostic).mockClear());

  it('rejects an unreadable target diagram', async () => {
    const { graph, calls, modeler, id } = await setup();
    const ops: GraphOp[] = [{ kind: 'update-element', id, patch: { name: 'x' } }];

    expect(await applyGraphOps(modeler, graph, graph, ops, '<not xml')).toBe(false);

    expect(recordDiagnostic).toHaveBeenCalledTimes(1);
    expect(recordDiagnostic).toHaveBeenCalledWith(
      'warn',
      'Incremental apply skipped',
      expect.stringMatching(/^target diagram unreadable: /),
    );
    expect(calls).not.toHaveBeenCalled();
  });

  it('rejects an op whose element is missing from the target', async () => {
    const { graph, calls, modeler, id } = await setup();
    const targetXml =
      '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"><process id="P"/></definitions>';
    const ops: GraphOp[] = [{ kind: 'update-element', id, patch: { name: 'x' } }];

    expect(await applyGraphOps(modeler, graph, graph, ops, targetXml)).toBe(false);

    expect(recordDiagnostic).toHaveBeenCalledTimes(1);
    expect(recordDiagnostic).toHaveBeenCalledWith(
      'warn',
      'Incremental apply skipped',
      `update-element ${id}: not in target`,
    );
    expect(calls).not.toHaveBeenCalled();
  });

  it.each([
    ['ref', { ref: 'Message_1' }],
    ['script', { script: 'x = 1' }],
    ['isInterrupting', { isInterrupting: false }],
    ['instantiate', { instantiate: true }],
  ] as const)('rejects a %s patch: it is applied by a full render', async (_name, patch) => {
    const { graph, targetXml, calls, modeler, id } = await setup();
    const ops: GraphOp[] = [{ kind: 'update-element', id, patch }];

    expect(await applyGraphOps(modeler, graph, graph, ops, targetXml)).toBe(false);

    expect(recordDiagnostic).toHaveBeenCalledWith('warn', 'Incremental apply skipped', `update-element ${id}: unsupported patch`);
    expect(calls).not.toHaveBeenCalled();
  });

  it('rejects a new element that points to a root element', async () => {
    const { graph, calls, modeler } = await setup();
    const created = { id: 'new_msg', type: 'bpmn:ReceiveTask' as const, name: 'Wait', ref: 'Message_1' };
    const withElement = { ...graph, elements: [...graph.elements, created] };
    const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(withElement).graph));
    expect(await applyGraphOps(modeler, graph, withElement, [{ kind: 'create-element', element: created }], xml)).toBe(false);
    expect(recordDiagnostic).toHaveBeenLastCalledWith('warn', 'Incremental apply skipped', 'create-element new_msg: points to a root element');
    expect(calls).not.toHaveBeenCalled();
  });

  it('rejects a group patch', async () => {
    const { graph, targetXml, calls, modeler, id } = await setup();
    const ops: GraphOp[] = [{ kind: 'update-element', id, patch: { group: 'g1' } }];

    expect(await applyGraphOps(modeler, graph, graph, ops, targetXml)).toBe(false);

    expect(recordDiagnostic).toHaveBeenCalledTimes(1);
    expect(recordDiagnostic).toHaveBeenCalledWith(
      'warn',
      'Incremental apply skipped',
      `update-element ${id}: unsupported patch`,
    );
    expect(calls).not.toHaveBeenCalled();
  });
});
