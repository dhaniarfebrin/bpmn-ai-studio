import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { getTemplate } from '@/features/chat/templates';
import { importBpmnXml } from '@/lib/bpmnImport';
import { diIssues } from '@/lib/testing/diShape';
import { errorsOf, validateBpmn } from '../../../scripts/validate-bpmn.mjs';
import { buildDiagramXml, layoutConnections, renderToModeler } from './canvasSync';

vi.mock('@/lib/autoLayout', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/autoLayout')>();
  return { ...original, autoLayoutXml: vi.fn(original.autoLayoutXml) };
});

const fixture = (path: string) => readFileSync(join(process.cwd(), 'src/lib/fixtures/camunda', path), 'utf8');

describe('layoutConnections', () => {
  const connection = (id: string, waypoints: number) => ({
    id,
    waypoints: [],
    di: { waypoint: Array.from({ length: waypoints }, () => ({})) },
  });

  function modeler(connections: ReturnType<typeof connection>[]) {
    const modeling = { layoutConnection: vi.fn() };
    const commandStack = { clear: vi.fn() };
    const services: Record<string, unknown> = {
      elementRegistry: { getAll: () => connections },
      modeling,
      commandStack,
    };
    return { m: { get: (name: string) => services[name] }, modeling, commandStack };
  }

  it('routes only the edges without DI waypoints by default', () => {
    const { m, modeling, commandStack } = modeler([connection('a', 0), connection('b', 2), connection('c', 4)]);
    layoutConnections(m as never);
    expect(modeling.layoutConnection.mock.calls.map(([c]) => c.id)).toEqual(['a']);
    expect(commandStack.clear).toHaveBeenCalledOnce();
  });

  it('routes every edge with all, and still clears the command stack', () => {
    const { m, modeling, commandStack } = modeler([connection('a', 0), connection('b', 2), connection('c', 4)]);
    layoutConnections(m as never, { all: true });
    expect(modeling.layoutConnection.mock.calls.map(([c]) => c.id)).toEqual(['a', 'b', 'c']);
    expect(commandStack.clear).toHaveBeenCalledOnce();
  });

  it('keeps going when one connection cannot be routed', () => {
    const { m, modeling, commandStack } = modeler([connection('a', 2), connection('b', 2)]);
    modeling.layoutConnection.mockImplementationOnce(() => {
      throw new Error('unroutable');
    });
    layoutConnections(m as never, { all: true });
    expect(modeling.layoutConnection).toHaveBeenCalledTimes(2);
    expect(commandStack.clear).toHaveBeenCalledOnce();
  });
});

describe('the layout fallback writes valid DI', () => {
  it.each([
    ['c7/handwritten-events-listeners-data.bpmn'],
    ['c8/handwritten-user-task-listeners-data.bpmn'],
  ])('%s', async (path) => {
    const { graph } = await importBpmnXml(fixture(path), path);
    // Both fall back on their own today (a data association crosses a task); forcing it keeps
    // the test on the fallback path if the layout ever improves.
    const { autoLayoutXml } = await import('@/lib/autoLayout');
    vi.mocked(autoLayoutXml).mockResolvedValueOnce({ ok: false, error: 'forced' });
    const built = await buildDiagramXml(graph);
    expect(built.laidOut).toBe(false);
    expect(built.xml).toBe(built.baseXml);
    expect(await diIssues(built.xml)).toEqual([]);
    expect(errorsOf(await validateBpmn(built.xml)).filter((e) => e.startsWith('xsd:'))).toEqual([]);
  });

  it('a forced fallback on a template', async () => {
    const { autoLayoutXml } = await import('@/lib/autoLayout');
    vi.mocked(autoLayoutXml).mockResolvedValueOnce({ ok: false, error: 'forced' });
    const built = await buildDiagramXml(getTemplate('leave-request', 'en'));
    expect(built.laidOut).toBe(false);
    expect(built.xml).toBe(built.baseXml);
    expect(built.baseXml).toContain('<di:waypoint');
    expect(await diIssues(built.baseXml)).toEqual([]);
    expect(errorsOf(await validateBpmn(built.baseXml)).filter((e) => e.startsWith('xsd:'))).toEqual([]);
  });
});

describe('renderToModeler', () => {
  // A modeler whose one connection already has DI waypoints, as the importer reads them.
  function canvasModeler() {
    const modeling = { layoutConnection: vi.fn() };
    const services: Record<string, unknown> = {
      elementRegistry: { getAll: () => [{ id: 'F1', waypoints: [], di: { waypoint: [{}, {}] } }] },
      modeling,
      commandStack: { clear: vi.fn() },
      canvas: { viewbox: vi.fn(() => ({ inner: { x: 0, y: 0, width: 100, height: 100 }, outer: { width: 800, height: 600 } })) },
    };
    const m = {
      importXML: vi.fn(async () => ({})),
      saveXML: vi.fn(async () => ({ xml: '<canvas/>' })),
      get: (name: string) => services[name],
    };
    return { m, modeling };
  }

  it('lets bpmn-js route every edge of the grid fallback', async () => {
    const { autoLayoutXml } = await import('@/lib/autoLayout');
    vi.mocked(autoLayoutXml).mockResolvedValueOnce({ ok: false, error: 'forced' });
    const { m, modeling } = canvasModeler();
    await renderToModeler(m, getTemplate('leave-request', 'en'));
    expect(modeling.layoutConnection).toHaveBeenCalledOnce();
  });

  it('keeps the auto-layout routes', async () => {
    const { m, modeling } = canvasModeler();
    await renderToModeler(m, getTemplate('leave-request', 'en'));
    expect(modeling.layoutConnection).not.toHaveBeenCalled();
  });
});
