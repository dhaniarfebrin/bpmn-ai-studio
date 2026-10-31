import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import { useAssistantSheet } from './useAssistantSheet';

// A minimal matchMedia over a fake viewport width, for the (max-width: Npx) queries the hook uses.
let width = 1440;
const listeners = new Set<() => void>();
const setWidth = (next: number) => {
  width = next;
  act(() => listeners.forEach((notify) => notify()));
};

beforeEach(() => {
  width = 1440;
  Object.defineProperty(window, 'innerWidth', { configurable: true, get: () => width });
  window.matchMedia = ((query: string) => {
    const max = Number(/max-width: (\d+)px/.exec(query)?.[1]);
    return {
      get matches() {
        return width <= max;
      },
      addEventListener: (_: string, notify: () => void) => listeners.add(notify),
      removeEventListener: (_: string, notify: () => void) => listeners.delete(notify),
    } as unknown as MediaQueryList;
  }) as typeof window.matchMedia;
  useAppStore.setState({ assistantSheetCollapsed: false, propertiesPanelCollapsed: true });
});
afterEach(() => {
  cleanup();
  listeners.clear();
});

const run = (emptyStart = false, replies = 0) =>
  renderHook(() => useAssistantSheet({ emptyStart, replies }));

describe('useAssistantSheet', () => {
  it('is open by default and follows the persisted flag when docked', () => {
    const { result } = run();
    expect(result.current.open).toBe(true);
    act(() => result.current.setOpen(false));
    expect(result.current.open).toBe(false);
    expect(useAppStore.getState().assistantSheetCollapsed).toBe(true);
  });

  it('stays open and cannot be minimized on an empty start', () => {
    const { result } = run(true);
    act(() => result.current.setOpen(false));
    expect(result.current.open).toBe(true);
    expect(result.current.forced).toBe(true);
  });

  it('lets both sheets be open at 1280px and wider', () => {
    setWidth(1280);
    const { result } = run();
    act(() => useAppStore.getState().togglePropertiesPanel());
    expect(result.current.open).toBe(true);
    expect(useAppStore.getState().propertiesPanelCollapsed).toBe(false);
  });

  it('opens one sheet at a time below 1280px, in both directions', () => {
    setWidth(1100);
    const { result } = run();
    act(() => useAppStore.getState().togglePropertiesPanel());
    expect(result.current.open).toBe(false);
    expect(useAppStore.getState().propertiesPanelCollapsed).toBe(false);
    act(() => result.current.setOpen(true));
    expect(result.current.open).toBe(true);
    expect(useAppStore.getState().propertiesPanelCollapsed).toBe(true);
  });

  it('gives way to the properties panel on an empty start below 1280px', () => {
    setWidth(1100);
    const { result } = run(true);
    expect(result.current.forced).toBe(true);
    act(() => useAppStore.getState().togglePropertiesPanel());
    expect(result.current.forced).toBe(false);
    expect(result.current.open).toBe(false);
  });

  it('drops the Assistant when the window shrinks with both sheets open', () => {
    const { result } = run();
    act(() => useAppStore.getState().togglePropertiesPanel());
    expect(result.current.open).toBe(true);
    setWidth(1100);
    expect(result.current.open).toBe(false);
    expect(useAppStore.getState().propertiesPanelCollapsed).toBe(false);
  });

  it('is a drawer under 1024px: closed unless the start is empty, and never forced', () => {
    setWidth(900);
    const closed = run(false);
    expect(closed.result.current.narrow).toBe(true);
    expect(closed.result.current.open).toBe(false);
    act(() => closed.result.current.setOpen(true));
    expect(closed.result.current.open).toBe(true);
    const empty = run(true);
    expect(empty.result.current.forced).toBe(false);
    expect(empty.result.current.open).toBe(true);
    act(() => empty.result.current.setOpen(false));
    expect(empty.result.current.open).toBe(false);
  });

  it('flags a reply that arrives while the sheet is out of view', () => {
    const { result, rerender } = renderHook((props) => useAssistantSheet(props), {
      initialProps: { emptyStart: false, replies: 1 },
    });
    act(() => result.current.setOpen(false));
    expect(result.current.unread).toBe(false);
    rerender({ emptyStart: false, replies: 2 });
    expect(result.current.unread).toBe(true);
    act(() => result.current.setOpen(true));
    expect(result.current.unread).toBe(false);
  });
});
