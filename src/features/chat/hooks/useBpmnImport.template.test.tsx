import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const canvas = vi.hoisted(() => ({
  readXml: vi.fn(),
  renderToModeler: vi.fn(),
}));
vi.mock('@/features/bpmn/canvasSync', () => canvas);
// The state-invariant heal has its own tests; here it would re-render against the mocked XML.
const bpmnImport = vi.hoisted(() => ({ importBpmnXml: vi.fn() }));
vi.mock('@/lib/bpmnImport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/bpmnImport')>()),
  importBpmnXml: bpmnImport.importBpmnXml,
}));
vi.mock('../submit/healIfDiverged', () => ({ healIfDiverged: vi.fn(async () => false) }));

import { useDmnStore } from '@/features/dmn/dmnStore';
import { useFormsStore } from '@/features/forms/formsStore';
import { BLANK_START_EVENT_ID } from '@/lib/constants';
import { loadDmn, saveDmn } from '@/lib/dmn/dmnStorage';
import { loadForms } from '@/lib/forms/formStorage';
import { useAppStore } from '@/store/useAppStore';
import { useBpmnImport } from './useBpmnImport';

type RegistryElement = { id: string; type: string; parent?: object };
const ROOT: RegistryElement = { id: 'Process_1', type: 'bpmn:Process' };
const child = (id: string, type: string): RegistryElement => ({ id, type, parent: ROOT });
const BLANK_CANVAS = [ROOT, child(BLANK_START_EVENT_ID, 'bpmn:StartEvent')];
let registry: RegistryElement[] = BLANK_CANVAS;

function setup(modelerReadyAfter = 0) {
  const modeler = { get: () => ({ getAll: () => registry }) } as never;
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
  return { deps, result, load: (id: string) => act(() => result.current.loadTemplate(id)) };
}

beforeEach(() => {
  localStorage.clear();
  useAppStore.setState({ locale: 'en', richGraph: null, bpmnImportWarnings: [] });
  canvas.readXml.mockResolvedValue('<xml/>');
  canvas.renderToModeler.mockResolvedValue(undefined);
  registry = BLANK_CANVAS;
  bpmnImport.importBpmnXml.mockReset();
  bpmnImport.importBpmnXml.mockRejectedValue(new Error('unreadable'));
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
    // An empty canvas leaves an empty restore point, so Undo can go back to it.
    expect(deps.saveSnapshot).toHaveBeenCalledWith(
      null,
      null,
      'Before loading the template Leave request',
      undefined,
      true,
    );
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

  it('shows the loaded message in the screen language but sends it to the model in English', async () => {
    useAppStore.setState({ locale: 'id' });
    const { deps, load } = setup();
    await load('leave-request');
    const [updater] = deps.updateMessages.mock.calls[0] as unknown as [
      (prev: unknown[]) => { display: string; payload: string }[],
    ];
    const [message] = updater([]);
    expect(message.display).toContain('Pengajuan cuti');
    expect(message.display).not.toContain('Loaded the template');
    expect(message.payload).toBe(
      'Loaded the template "Pengajuan cuti". Edit it on the canvas, or describe a change in the prompt box.',
    );
  });

  it('does not ask on a blank canvas, which holds only the default start event', async () => {
    registry = BLANK_CANVAS;
    const { deps, load } = setup();
    await load('leave-request');
    expect(deps.requestConfirmation).not.toHaveBeenCalled();
    expect(deps.setRichGraph).toHaveBeenCalledTimes(1);
  });

  it('does not ask when even the default start event was deleted', async () => {
    registry = [ROOT];
    const { deps, load } = setup();
    await load('leave-request');
    expect(deps.requestConfirmation).not.toHaveBeenCalled();
  });

  it('ignores labels when deciding whether the canvas is blank', async () => {
    registry = [...BLANK_CANVAS, child(`${BLANK_START_EVENT_ID}_label`, 'label')];
    const { deps, load } = setup();
    await load('leave-request');
    expect(deps.requestConfirmation).not.toHaveBeenCalled();
  });

  // A hand-drawn canvas never has a stored graph, so the confirm is its only protection.
  it.each([
    ['a task', 'bpmn:Task'],
    ['a pool', 'bpmn:Participant'],
    ['a lane', 'bpmn:Lane'],
    ['a subprocess', 'bpmn:SubProcess'],
    ['a connection', 'bpmn:SequenceFlow'],
    ['a boundary event', 'bpmn:BoundaryEvent'],
  ])('asks before replacing %s the user drew, and keeps it when declined', async (_name, type) => {
    registry = [...BLANK_CANVAS, child('Drawn_1', type)];
    const { deps, load } = setup();
    deps.requestConfirmation.mockResolvedValueOnce(false);
    await load('leave-request');

    expect(deps.requestConfirmation).toHaveBeenCalledTimes(1);
    expect(canvas.renderToModeler).not.toHaveBeenCalled();
    expect(deps.setRichGraph).not.toHaveBeenCalled();
  });

  it('snapshots a hand-drawn canvas by importing it, so Undo can restore it', async () => {
    const drawn = { process: { id: 'Process_1' }, elements: [] };
    bpmnImport.importBpmnXml.mockResolvedValueOnce({ graph: drawn, skipped: [] });
    registry = [...BLANK_CANVAS, child('Drawn_1', 'bpmn:Task')];
    const { deps, load } = setup();
    await load('leave-request');

    expect(bpmnImport.importBpmnXml).toHaveBeenCalledWith('<xml/>', 'canvas.bpmn');
    expect(deps.saveSnapshot).toHaveBeenCalledWith('<xml/>', drawn, 'Before loading the template Leave request');
  });

  it('still loads the template when the hand-drawn canvas cannot be imported', async () => {
    registry = [...BLANK_CANVAS, child('Drawn_1', 'bpmn:Task')];
    const { deps, load } = setup();
    await load('leave-request');

    expect(deps.saveSnapshot).toHaveBeenCalledWith('<xml/>', null, 'Before loading the template Leave request');
    expect(deps.setRichGraph).toHaveBeenCalledTimes(1);
  });

  it('asks about a canvas holding only a pool and lane, then replaces it once confirmed', async () => {
    registry = [ROOT, child('Participant_1', 'bpmn:Participant'), child('Lane_1', 'bpmn:Lane')];
    const { deps, load } = setup();
    await load('leave-request');
    expect(deps.requestConfirmation).toHaveBeenCalledTimes(1);
    expect(canvas.renderToModeler).toHaveBeenCalledTimes(1);
    expect(deps.setRichGraph).toHaveBeenCalledTimes(1);
  });

  it('gives a double click one load, one message, one toast and no confirm over the template', async () => {
    let finishRender: () => void = () => {};
    canvas.renderToModeler.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishRender = resolve)),
    );
    const { deps, result } = setup();
    await act(async () => {
      const first = result.current.loadTemplate('leave-request');
      await vi.waitFor(() => expect(canvas.renderToModeler).toHaveBeenCalledTimes(1));
      // The second click lands while the first render runs, and the canvas already holds the
      // template's lanes: they must not be mistaken for a hand drawing.
      registry = [...BLANK_CANVAS, child('lane_hr', 'bpmn:Lane'), child('start', 'bpmn:StartEvent')];
      const second = result.current.loadTemplate('leave-request');
      finishRender();
      await Promise.all([first, second]);
    });

    expect(deps.requestConfirmation).not.toHaveBeenCalled();
    expect(canvas.renderToModeler).toHaveBeenCalledTimes(1);
    expect(deps.setRichGraph).toHaveBeenCalledTimes(1);
    expect(deps.updateMessages).toHaveBeenCalledTimes(1);
    expect(deps.notifyCompletion).toHaveBeenCalledTimes(1);
  });

  it('accepts a new load after the previous one finished or failed', async () => {
    canvas.renderToModeler.mockRejectedValueOnce(new Error('boom'));
    const { deps, load } = setup();
    await load('leave-request');
    await load('leave-request');
    expect(canvas.renderToModeler).toHaveBeenCalledTimes(2);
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

  describe('sample forms and decision', () => {
    it('seeds one form per user task and the decision, and reloads both stores', async () => {
      const { deps, load } = setup();
      await load('reimburse-biaya');

      expect(Object.keys(loadForms().forms).sort()).toEqual(['t_claim', 't_fin', 't_mgr', 't_pay']);
      expect(loadForms().names.t_claim).toBe('Submit the expense claim with receipts');
      expect(Object.keys(useFormsStore.getState().forms).sort()).toEqual(['t_claim', 't_fin', 't_mgr', 't_pay']);
      expect(loadDmn()?.xml).toContain('id="expenseRoute"');
      expect(useDmnStore.getState().count).toBe(1);
      const [updater] = deps.updateMessages.mock.calls[0] as unknown as [
        (prev: unknown[]) => { display: string }[],
      ];
      expect(updater([])[0].display).toContain('sample forms');
    });

    it('keeps a stored decision document and says so', async () => {
      const own = '<definitions id="d"><decision id="old" name="old"/></definitions>';
      saveDmn(own, 'none');
      const { deps, load } = setup();
      await load('reimburse-biaya');
      expect(loadDmn()?.xml).toBe(own);
      expect(Object.keys(loadForms().forms)).toHaveLength(4);
      const [updater] = deps.updateMessages.mock.calls[0] as unknown as [
        (prev: unknown[]) => { display: string }[],
      ];
      expect(updater([])[0].display).toContain('the sample decision was not added');
    });

    it('does not mention a decision for a template that has only forms', async () => {
      const { deps, load } = setup();
      await load('klaim-bpjs-karyawan');
      expect(loadDmn()).toBeNull();
      const [updater] = deps.updateMessages.mock.calls[0] as unknown as [
        (prev: unknown[]) => { display: string }[],
      ];
      expect(updater([])[0].display).toContain('sample forms');
      expect(updater([])[0].display).not.toContain('decision');
    });

    it('seeds forms in the screen language', async () => {
      useAppStore.setState({ locale: 'id' });
      const { load } = setup();
      await load('reimburse-biaya');
      expect(loadForms().forms.t_pay?.title).toBe('Pembayaran');
    });

    it('seeds nothing for a template without samples, and keeps the plain message', async () => {
      const { deps, load } = setup();
      await load('leave-request');
      expect(loadForms().forms).toEqual({});
      expect(loadDmn()).toBeNull();
      const [updater] = deps.updateMessages.mock.calls[0] as unknown as [
        (prev: unknown[]) => { display: string }[],
      ];
      expect(updater([])[0].display).not.toContain('sample forms');
    });

    it('still loads the template when the stores refuse the write', async () => {
      localStorage.setItem('bpmn-studio.forms.v2', '{}');
      localStorage.setItem('bpmn-studio.dmn.v2', '{}');
      const { deps, load } = setup();
      await load('reimburse-biaya');
      expect(deps.setRichGraph).toHaveBeenCalledTimes(1);
      expect(deps.setRenderError).not.toHaveBeenCalledWith(expect.stringContaining('failed'));
      expect(loadForms().forms).toEqual({});
      expect(loadDmn()).toBeNull();
      const [updater] = deps.updateMessages.mock.calls[0] as unknown as [
        (prev: unknown[]) => { display: string }[],
      ];
      expect(updater([])[0].display).not.toContain('sample forms');
    });
  });
});
