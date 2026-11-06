import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDmnStore } from '@/features/dmn/dmnStore';
import { embedDecisions } from '@/lib/dmn/dmnEmbed';
import { loadDmn, saveDmn } from '@/lib/dmn/dmnStorage';
import { resetPageState } from '@/lib/workspace';

const XML = '<definitions />';
const modeler = {
  importXML: async () => ({}),
  saveXML: async () => ({ xml: XML }),
  get: () => {
    throw new Error('no services in tests');
  },
};

vi.mock('@/features/bpmn/canvasSync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/bpmn/canvasSync')>()),
  renderToModeler: async () => {},
  captureCanvasPositions: () => new Map(),
  restoreCanvasPositions: () => {},
}));
vi.mock('../submit/reconcileCanvas', () => ({ reconcileCanvas: async () => ({}) }));
vi.mock('../submit/healIfDiverged', () => ({ healIfDiverged: async () => {} }));

import { useBpmnImport } from './useBpmnImport';

const doc = (id: string) =>
  `<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" id="d"><decision id="${id}" name="${id}"><decisionTable id="t_${id}"><rule id="Rule_2"/></decisionTable></decision></definitions>`;
const BPMN = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D" targetNamespace="http://example.com">
  <bpmn:process id="P" isExecutable="true"><bpmn:startEvent id="S" /><bpmn:endEvent id="E" /><bpmn:sequenceFlow id="F" sourceRef="S" targetRef="E" /></bpmn:process>
</bpmn:definitions>`;

function setup() {
  const applied = { graph: () => null, xml: () => XML, commitGraph: vi.fn(), commitXml: vi.fn() };
  const { result } = renderHook(() =>
    useBpmnImport({
      getModeler: () => modeler as never,
      setBpmnImporter: () => {},
      applied: applied as never,
      saveSnapshot: vi.fn(),
      clearRedo: vi.fn(),
      setRichGraph: vi.fn(),
      requestConfirmation: async () => true,
      updateMessages: vi.fn(),
      notifyCompletion: vi.fn(),
      setError: vi.fn(),
      setRenderError: vi.fn(),
      setLastFailedInput: vi.fn(),
      setCompletion: vi.fn(),
    }),
  );
  return result;
}

beforeEach(() => {
  resetPageState();
  useDmnStore.setState({ pendingImport: null });
});
afterEach(cleanup);

describe('importBpmn with embedded decisions', () => {
  it('stores them when the diagram has none', async () => {
    const hook = setup();
    await act(async () => hook.current.importBpmn(embedDecisions(BPMN, doc('risk')), 'a.bpmn'));
    expect(loadDmn()?.xml).toContain('id="risk"');
  });

  it('asks before replacing existing decisions', async () => {
    saveDmn(doc('old'), 'none');
    const hook = setup();
    await act(async () => hook.current.importBpmn(embedDecisions(BPMN, doc('risk')), 'a.bpmn'));
    expect(useDmnStore.getState().pendingImport).not.toBeNull();
    expect(loadDmn()?.xml).toContain('id="old"');
  });

  it('leaves stored decisions alone when the file carries none', async () => {
    saveDmn(doc('old'), 'none');
    const hook = setup();
    await act(async () => hook.current.importBpmn(BPMN, 'a.bpmn'));
    expect(useDmnStore.getState().pendingImport).toBeNull();
    expect(loadDmn()?.xml).toContain('id="old"');
  });

  it('does not ask when the file carries the decisions the diagram already has', async () => {
    saveDmn(doc('risk'), 'none');
    const hook = setup();
    await act(async () => hook.current.importBpmn(embedDecisions(BPMN, doc('risk')), 'a.bpmn'));
    expect(useDmnStore.getState().pendingImport).toBeNull();
    expect(loadDmn()?.xml).toContain('id="risk"');
  });

  it('moves the stored decisions to the file engine while the replace question is open', async () => {
    saveDmn(doc('old'), 'none');
    const hook = setup();
    const c8 = BPMN.replace(
      'id="D"',
      'xmlns:modeler="http://camunda.org/schema/modeler/1.0" modeler:executionPlatform="Camunda Cloud" modeler:executionPlatformVersion="8.6.0" id="D"',
    );
    await act(async () => hook.current.importBpmn(embedDecisions(c8, doc('risk')), 'a.bpmn'));
    expect(useDmnStore.getState().pendingImport).not.toBeNull();
    expect(loadDmn()?.xml).toContain('id="old"');
    expect(loadDmn()?.target).toBe('c8');
  });
});
