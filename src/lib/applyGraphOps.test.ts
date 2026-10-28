/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { applyGraphOps } from './applyGraphOps';
import { importBpmnXml } from './bpmnImport';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import { richGraphToRenderGraph } from './richGraphToRender';

describe('applyGraphOps', () => {
  it('returns false before any mutation for an unsupported op', async () => {
    const { graph } = await importBpmnXml(readFileSync('e2e/fixtures/coverage-valid.bpmn', 'utf8'));
    const targetXml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(graph).graph));
    const calls = vi.fn();
    const modeling = new Proxy({}, { get: (_t, name) => (...args: unknown[]) => calls(name, args) });
    const shape = { id: 'manual', x: 0, y: 0, width: 100, height: 80 };
    const services: Record<string, unknown> = {
      elementRegistry: { get: (id: string) => (id === 'manual' ? shape : undefined), getAll: () => [shape] },
      canvas: { getRootElement: () => ({}) },
      modeling,
      elementFactory: { createShape: calls },
      bpmnFactory: { create: calls },
      moddleCopy: { copyElement: calls },
      bpmnReplace: { replaceElement: calls },
      commandStack: { clear: calls },
    };
    const modeler = { get: (name: string) => services[name] };

    const applied = await applyGraphOps(
      modeler,
      graph,
      graph,
      [{ kind: 'update-element', id: 'manual', patch: { laneId: 'lane_other' } }],
      targetXml,
    );

    expect(applied).toBe(false);
    expect(calls).not.toHaveBeenCalled();
  });
});
