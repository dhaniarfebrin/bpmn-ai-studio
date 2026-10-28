import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import type BpmnModeler from 'bpmn-js/lib/Modeler';
import { BpmnModelerProvider, useBpmnModeler } from './BpmnModelerContext';

const wrapper = ({ children }: { children: ReactNode }) => (
  <BpmnModelerProvider>{children}</BpmnModelerProvider>
);

describe('importBpmnFile', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('waits for both the importer and the modeler', async () => {
    const { result } = renderHook(() => useBpmnModeler(), { wrapper });
    const importer = vi.fn().mockResolvedValue(undefined);
    const pending = result.current.importBpmnFile('<xml/>', 'a.bpmn');
    setTimeout(() => {
      result.current.setBpmnImporter(importer);
      result.current.setModeler({} as BpmnModeler);
    }, 200);
    await vi.advanceTimersByTimeAsync(300);
    await expect(pending).resolves.toBeUndefined();
    expect(importer).toHaveBeenCalledWith('<xml/>', 'a.bpmn');
  });

  it('rejects when neither is ever set', async () => {
    const { result } = renderHook(() => useBpmnModeler(), { wrapper });
    const pending = result.current.importBpmnFile('<xml/>', 'a.bpmn');
    const assertion = expect(pending).rejects.toThrow('BPMN importer is not ready');
    await vi.advanceTimersByTimeAsync(10_100);
    await assertion;
  });
});
