import { act, cleanup, renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import type { PlaceholderSyncer, TargetChanger } from '@/features/bpmn/BpmnModelerContext';
import { readXml } from '@/features/bpmn/canvasSync';
import { useDmnStore } from '@/features/dmn/dmnStore';
import { linkDecision, readLink } from '@/lib/dmn/decisionLink';
import { loadDmn, saveDmn } from '@/lib/dmn/dmnStorage';
import { fillPlaceholders } from '@/lib/enginePlaceholders';
import { withTarget } from '@/lib/engineTarget';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useAppStore } from '@/store/useAppStore';
import { reconcileCanvas } from '../submit/reconcileCanvas';
import { useTargetChange } from './useTargetChange';

vi.mock('@/features/bpmn/canvasSync', () => ({ readXml: vi.fn(async () => '<xml/>') }));
vi.mock('../submit/reconcileCanvas', () => ({ reconcileCanvas: vi.fn() }));

const base = (): RichGraph => ({
  version: 1,
  description: 'd',
  meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: '', editHistory: [] },
  process: { id: 'P', name: 'Order', kind: 'process' },
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'Start' },
    { id: 'T', type: 'bpmn:ServiceTask', name: 'Pay' },
    { id: 'E', type: 'bpmn:EndEvent', name: 'End' },
  ],
  flows: [
    { id: 'f1', from: 'S', to: 'T', kind: 'sequence' },
    { id: 'f2', from: 'T', to: 'E', kind: 'sequence' },
  ],
});

beforeEach(() => {
  localStorage.clear();
  useAppStore.setState({ richGraph: null, pendingTarget: 'none', assistantBusy: false });
  useDmnStore.setState(useDmnStore.getInitialState());
});
afterEach(cleanup);

function setup(graph: RichGraph | null, { reconciled }: { reconciled?: RichGraph } = {}) {
  useAppStore.setState({ richGraph: graph });
  vi.mocked(reconcileCanvas).mockResolvedValue(reconciled ?? graph);
  const replaceDiagram = vi.fn(async () => {});
  const importXML = vi.fn(async () => ({}));
  const modelers = [{ importXML }, { importXML: vi.fn(async () => ({})) }];
  let index = 0;
  const ensureModelerTarget = vi.fn(() => {
    index = 1;
    return 'none' as const;
  });
  let changer: TargetChanger | null = null;
  let syncer: PlaceholderSyncer | null = null;
  renderHook(() =>
    useTargetChange({
      getModeler: () => modelers[index] as unknown as BpmnModeler,
      ensureModelerTarget,
      setTargetChanger: (c) => void (changer = c),
      setPlaceholderSyncer: (s) => void (syncer = s),
      applied: { graph: () => graph, xml: () => '<xml/>', commitApplied: vi.fn(), commitGraph: vi.fn(), commitXml: vi.fn() },
      replaceDiagram,
      updateMessages: vi.fn(),
      notifyCompletion: vi.fn(),
      setRenderError: vi.fn(),
    }),
  );
  return {
    change: (target: Parameters<TargetChanger>[0]) => act(() => changer!(target)),
    sync: (options?: Parameters<PlaceholderSyncer>[0]) => act(() => syncer!(options)),
    replaceDiagram,
    ensureModelerTarget,
    modelers,
  };
}

describe('choosing an engine for a diagram', () => {
  it('plain to Camunda 8 writes the target and the platform attributes, and keeps the shapes where they are', async () => {
    const { change, replaceDiagram } = setup(base());
    expect(await change('c8')).toEqual({ ok: true });
    const [graph, label, built, options] = replaceDiagram.mock.calls[0] as unknown as [RichGraph, string, unknown, object];
    expect(graph.target).toBe('c8');
    expect(graph.docAttrs?.attrs).toMatchObject({
      'modeler:executionPlatform': 'Camunda Cloud',
      'modeler:executionPlatformVersion': '8.6.0',
    });
    expect(label).toContain('Camunda 8');
    expect(built).toBeUndefined();
    expect(options).toEqual({ keepPositions: true });
  });

  it('does nothing when the engine is already the one picked', async () => {
    const { change, replaceDiagram } = setup(withTarget(base(), 'c7'));
    expect(await change('c7')).toEqual({ ok: true });
    expect(replaceDiagram).not.toHaveBeenCalled();
  });

  it.each([
    ['c7', 'c8'],
    ['c8', 'c7'],
  ] as const)('%s to %s is refused', async (from, to) => {
    const { change, replaceDiagram } = setup(withTarget(base(), from));
    expect(await change(to)).toEqual({ ok: false, reason: 'engine-to-engine' });
    expect(replaceDiagram).not.toHaveBeenCalled();
  });

  it('Camunda to plain is refused once the diagram holds engine settings, which are read from the canvas first', async () => {
    const stored = withTarget(base(), 'c7');
    const edited: RichGraph = {
      ...stored,
      elements: stored.elements.map((e) => (e.id === 'T' ? { ...e, ext: { props: { 'camunda:topic': 'pay' } } } : e)),
    };
    // The stored graph is clean; the canvas (reconciled) has the user's setting.
    const { change, replaceDiagram } = setup(stored, { reconciled: edited });
    expect(await change('none')).toEqual({ ok: false, reason: 'has-engine-data' });
    expect(replaceDiagram).not.toHaveBeenCalled();
  });

  it('Camunda to plain drops the placeholders the app filled in, and the platform attributes', async () => {
    const filled = fillPlaceholders(withTarget(base(), 'c7')).graph;
    const { change, replaceDiagram } = setup(filled);
    expect(await change('none')).toEqual({ ok: true });
    const [graph] = replaceDiagram.mock.calls[0] as unknown as [RichGraph];
    expect(graph.target).toBeUndefined();
    expect(graph.docAttrs).toBeUndefined();
    expect(graph.process.ext).toBeUndefined();
    expect(graph.elements.find((e) => e.id === 'T')?.ext).toBeUndefined();
  });

  it('waits while the assistant is busy', async () => {
    const { change, replaceDiagram } = setup(base());
    useAppStore.setState({ assistantBusy: true });
    expect(await change('c7')).toEqual({ ok: false, reason: 'busy' });
    expect(replaceDiagram).not.toHaveBeenCalled();
  });

  it('a render failure leaves the busy flag cleared and reports it', async () => {
    const { change, replaceDiagram } = setup(base());
    replaceDiagram.mockRejectedValueOnce(new Error('boom'));
    expect(await change('c7')).toEqual({ ok: false, reason: 'failed' });
    expect(useAppStore.getState().assistantBusy).toBe(false);
  });
});

describe('choosing an engine before a diagram exists', () => {
  it('keeps the choice for the first diagram and moves the canvas to a modeler of that engine', async () => {
    const { change, replaceDiagram, ensureModelerTarget, modelers } = setup(null);
    expect(await change('c8')).toEqual({ ok: true });
    expect(useAppStore.getState().pendingTarget).toBe('c8');
    expect(ensureModelerTarget).toHaveBeenCalledWith('c8');
    expect(replaceDiagram).not.toHaveBeenCalled();
    // What was on the canvas is imported into the new modeler.
    expect(readXml).toHaveBeenCalled();
    expect(modelers[1].importXML).toHaveBeenCalledWith('<xml/>');
  });

  it('any engine can be picked, also after another one', async () => {
    const { change } = setup(null);
    useAppStore.setState({ pendingTarget: 'c8' });
    expect(await change('c7')).toEqual({ ok: true });
    expect(useAppStore.getState().pendingTarget).toBe('c7');
  });
});

describe('placeholder sync', () => {
  it('fills the steps added by hand, in place and without a restore point', async () => {
    const { sync, replaceDiagram } = setup(withTarget(base(), 'c7'));
    await sync();
    expect(replaceDiagram).toHaveBeenCalledTimes(1);
    expect((replaceDiagram.mock.calls[0] as unknown[])[3]).toEqual({ keepPositions: true, snapshot: false });
  });

  it('does nothing when every step already has what it needs, and for a plain diagram', async () => {
    const filled = fillPlaceholders(withTarget(base(), 'c8')).graph;
    const a = setup(filled);
    await a.sync();
    expect(a.replaceDiagram).not.toHaveBeenCalled();
    cleanup();
    const b = setup(base());
    await b.sync();
    expect(b.replaceDiagram).not.toHaveBeenCalled();
  });
});

describe('placeholder sync with adopt', () => {
  const moved = (): RichGraph => ({ ...base(), description: 'edited by hand' });

  it('stores the canvas edits of a plain diagram, without a render', async () => {
    const { sync, replaceDiagram } = setup(base(), { reconciled: moved() });
    await sync({ adopt: true });
    expect(replaceDiagram).not.toHaveBeenCalled();
    expect(useAppStore.getState().richGraph?.description).toBe('edited by hand');
  });

  it('leaves the stored graph alone when the canvas matches it, and without adopt', async () => {
    const a = setup(base(), { reconciled: base() });
    await a.sync({ adopt: true });
    expect(useAppStore.getState().richGraph).toEqual(base());
    cleanup();
    const b = setup(base(), { reconciled: moved() });
    await b.sync();
    expect(useAppStore.getState().richGraph?.description).toBe('d');
  });
});

describe('decisions follow the engine', () => {
  const fixture = (file: string) => readFileSync(path.resolve(__dirname, '../../../lib/fixtures/dmn', file), 'utf8');
  const PLAIN = fixture('full.dmn');
  const WITH_ENGINE_DATA = fixture('c7.dmn');

  // A diagram whose Pay step is a Business Rule Task linked to Decision_risk, on the plain engine.
  const linked = (): RichGraph => {
    const g = base();
    const converted: RichGraph = { ...g, elements: g.elements.map((e) => (e.id === 'T' ? { ...e, type: 'bpmn:BusinessRuleTask' as const } : e)) };
    const result = linkDecision(converted, 'T', { decisionId: 'Decision_risk' });
    if (!result.ok) throw new Error('link failed');
    return result.graph;
  };
  const task = (graph: RichGraph) => graph.elements.find((e) => e.id === 'T')!;

  it('plain to Camunda 7 moves the link to the engine attributes and writes the decisions for Camunda 7', async () => {
    saveDmn(PLAIN, 'none');
    const { change, replaceDiagram } = setup(linked());
    expect(await change('c7')).toEqual({ ok: true });
    const [graph] = replaceDiagram.mock.calls[0] as unknown as [RichGraph];
    expect(readLink(task(graph), 'c7')).toMatchObject({ decisionId: 'Decision_risk', mapping: 'singleEntry' });
    expect(task(graph).ext?.attrs?.['studio:decisionRef']).toBeUndefined();
    const record = loadDmn()!;
    expect(record.target).toBe('c7');
    expect(record.xml).toContain('Camunda Platform');
    expect(record.xml).toContain('camunda:historyTimeToLive="180"');
    // The workspace store shows what was stored.
    expect(useDmnStore.getState()).toMatchObject({ target: 'c7', xml: record.xml });
  });

  it('plain to Camunda 8 gives the link a called decision', async () => {
    saveDmn(PLAIN, 'none');
    const { change, replaceDiagram } = setup(linked());
    expect(await change('c8')).toEqual({ ok: true });
    const [graph] = replaceDiagram.mock.calls[0] as unknown as [RichGraph];
    expect(readLink(task(graph), 'c8')).toMatchObject({ decisionId: 'Decision_risk' });
    expect(loadDmn()?.target).toBe('c8');
    expect(loadDmn()?.xml).toContain('Camunda Cloud');
  });

  it('keeps the decisions as they were when the diagram does not render', async () => {
    saveDmn(PLAIN, 'none');
    const { change, replaceDiagram } = setup(linked());
    replaceDiagram.mockRejectedValueOnce(new Error('boom'));
    expect(await change('c7')).toEqual({ ok: false, reason: 'failed' });
    expect(loadDmn()).toMatchObject({ xml: PLAIN, target: 'none' });
  });

  it('refuses plain once the decisions hold engine settings, although the diagram holds none', async () => {
    saveDmn(WITH_ENGINE_DATA, 'c7');
    const { change, replaceDiagram } = setup(withTarget(base(), 'c7'));
    expect(await change('none')).toEqual({ ok: false, reason: 'has-engine-data' });
    expect(replaceDiagram).not.toHaveBeenCalled();
    expect(loadDmn()).toMatchObject({ xml: WITH_ENGINE_DATA, target: 'c7' });
  });

  it('leaves the decisions alone when none are stored', async () => {
    const { change } = setup(base());
    expect(await change('c7')).toEqual({ ok: true });
    expect(loadDmn()).toBeNull();
  });

  describe('without a process', () => {
    it('moves the decisions with the choice, and the first diagram will take it', async () => {
      saveDmn(PLAIN, 'none');
      const { change } = setup(null);
      expect(await change('c8')).toEqual({ ok: true });
      expect(useAppStore.getState().pendingTarget).toBe('c8');
      expect(loadDmn()?.target).toBe('c8');
      expect(loadDmn()?.xml).toContain('Camunda Cloud');
    });

    it('refuses to go from one engine to the other, and to plain with engine settings', async () => {
      saveDmn(WITH_ENGINE_DATA, 'c7');
      const { change } = setup(null);
      useAppStore.setState({ pendingTarget: 'c7' });
      expect(await change('c8')).toEqual({ ok: false, reason: 'engine-to-engine' });
      expect(await change('none')).toEqual({ ok: false, reason: 'has-engine-data' });
      expect(useAppStore.getState().pendingTarget).toBe('c7');
      expect(loadDmn()).toMatchObject({ xml: WITH_ENGINE_DATA, target: 'c7' });
    });

    it('goes back to plain while the decisions hold nothing of the engine', async () => {
      saveDmn(PLAIN, 'c8');
      const { change } = setup(null);
      useAppStore.setState({ pendingTarget: 'c8' });
      expect(await change('none')).toEqual({ ok: true });
      expect(loadDmn()?.target).toBe('none');
    });
  });
});
