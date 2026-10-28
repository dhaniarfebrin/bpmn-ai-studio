import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const canvas = vi.hoisted(() => ({
  readXml: vi.fn(),
  renderToModeler: vi.fn(),
  captureCanvasPositions: vi.fn(),
}));
vi.mock('@/features/bpmn/canvasSync', () => canvas);

import { useAppStore } from '@/store/useAppStore';
import { useBpmnImport } from './useBpmnImport';

function setup(modelerReadyAfter = 0) {
  const modeler = {} as never;
  let polls = 0;
  const applied = {
    graph: vi.fn(() => null),
    xml: vi.fn(() => null),
    commitApplied: vi.fn(),
    commitGraph: vi.fn(),
    commitXml: vi.fn(),
  };
  const deps = {
    getModeler: () => (polls++ < modelerReadyAfter ? null : modeler),
    setBpmnImporter: vi.fn(),
    applied,
    saveSnapshot: vi.fn(),
    clearRedo: vi.fn(),
    setRichGraph: vi.fn(),
    requestConfirmation: vi.fn(async () => true),
    updateMessages: vi.fn(),
    notifyCompletion: vi.fn(),
    setError: vi.fn(),
    setRenderError: vi.fn(),
    setLastFailedInput: vi.fn(),
    setCompletion: vi.fn(),
  };
  const { result } = renderHook(() => useBpmnImport(deps));
  return { deps, load: (id: string) => act(() => result.current.loadTemplate(id)) };
}

beforeEach(() => {
  localStorage.clear();
  useAppStore.setState({ locale: 'en', richGraph: null, bpmnImportWarnings: [] });
  canvas.readXml.mockResolvedValue('<xml/>');
  canvas.renderToModeler.mockResolvedValue(undefined);
  canvas.captureCanvasPositions.mockReturnValue(new Map());
});
afterEach(() => {
  cleanup();
  useAppStore.setState({ locale: 'en' });
});

describe('loadTemplate', () => {
  it('renders the template and commits it like any replaced diagram, with no model call', async () => {
    const { deps, load } = setup();
    await load('leave-request');

    expect(deps.requestConfirmation).not.toHaveBeenCalled();
    const graph = canvas.renderToModeler.mock.calls[0][1];
    expect(graph.process.name).toBe('Leave request');
    expect(graph.lanes.map((lane: { name: string }) => lane.name)).toEqual([
      'Employee',
      'Manager',
      'HR',
    ]);
    expect(deps.applied.commitGraph).toHaveBeenCalledWith(graph);
    expect(deps.setRichGraph).toHaveBeenCalledWith(graph);
    expect(deps.clearRedo).toHaveBeenCalled();
    expect(deps.updateMessages).toHaveBeenCalledTimes(1);
    expect(deps.notifyCompletion).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'diagram-generated', title: 'Template loaded' }),
    );
    expect(deps.setRenderError).toHaveBeenCalledWith(null);
  });

  it('waits for the lazy canvas instead of failing right after page load', async () => {
    const { deps, load } = setup(3);
    await load('leave-request');
    expect(deps.setRichGraph).toHaveBeenCalledTimes(1);
    expect(deps.setRenderError).not.toHaveBeenCalledWith(expect.stringContaining('not ready'));
  });

  it('loads the Indonesian variant when the locale is id', async () => {
    useAppStore.setState({ locale: 'id' });
    const { load } = setup();
    await load('leave-request');
    expect(canvas.renderToModeler.mock.calls[0][1].process.name).toBe('Pengajuan cuti');
  });

  it('does not ask on a blank canvas, which holds only the default start event', async () => {
    canvas.captureCanvasPositions.mockReturnValue(new Map([['StartEvent_1', { x: 152, y: 102 }]]));
    const { deps, load } = setup();
    await load('leave-request');
    expect(deps.requestConfirmation).not.toHaveBeenCalled();
    expect(deps.setRichGraph).toHaveBeenCalledTimes(1);
  });

  it('asks before replacing shapes the user drew, and keeps them when declined', async () => {
    canvas.captureCanvasPositions.mockReturnValue(new Map([['Task_1', { x: 1, y: 1 }]]));
    const { deps, load } = setup();
    deps.requestConfirmation.mockResolvedValueOnce(false);
    await load('leave-request');

    expect(deps.requestConfirmation).toHaveBeenCalledTimes(1);
    expect(canvas.renderToModeler).not.toHaveBeenCalled();
    expect(deps.setRichGraph).not.toHaveBeenCalled();
  });

  it('replaces the drawing once confirmed', async () => {
    canvas.captureCanvasPositions.mockReturnValue(new Map([['Task_1', { x: 1, y: 1 }]]));
    const { deps, load } = setup();
    await load('leave-request');
    expect(canvas.renderToModeler).toHaveBeenCalledTimes(1);
    expect(deps.setRichGraph).toHaveBeenCalledTimes(1);
  });

  it('shows a render error and commits nothing when rendering fails', async () => {
    canvas.renderToModeler.mockRejectedValue(new Error('boom'));
    const { deps, load } = setup();
    await load('leave-request');

    expect(deps.setRenderError).toHaveBeenLastCalledWith('Failed to render diagram: boom');
    expect(deps.setRichGraph).not.toHaveBeenCalled();
    expect(deps.notifyCompletion).not.toHaveBeenCalled();
  });
});
