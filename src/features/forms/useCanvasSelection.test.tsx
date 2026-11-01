import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CanvasSelected } from '@/features/bpmn/useCanvasSelection';

let list: CanvasSelected[] = [];
vi.mock('@/features/bpmn/useCanvasSelection', () => ({ useCanvasSelectionList: () => list }));
vi.mock('@/features/bpmn/BpmnModelerContext', () => ({ useBpmnModeler: () => ({ getModeler: () => null }) }));

import { cleanup } from '@testing-library/react';
import { useCanvasSelection } from './useCanvasSelection';

afterEach(cleanup);

describe('forms useCanvasSelection', () => {
  it('is null when nothing is selected', () => {
    list = [];
    expect(renderHook(() => useCanvasSelection()).result.current).toBeNull();
  });

  it('is the first selected item, with its id and type only', () => {
    list = [
      { id: 'a', type: 'bpmn:UserTask', name: 'A' },
      { id: 'b', type: 'bpmn:Task', name: 'B' },
    ];
    expect(renderHook(() => useCanvasSelection()).result.current).toEqual({ id: 'a', type: 'bpmn:UserTask' });
  });

  it('keeps its identity while the first item stays the same', () => {
    list = [{ id: 'a', type: 'bpmn:UserTask', name: 'A' }];
    const { result, rerender } = renderHook(() => useCanvasSelection());
    const first = result.current;
    list = [{ id: 'a', type: 'bpmn:UserTask', name: 'Renamed' }];
    rerender();
    expect(result.current).toBe(first);
  });
});
