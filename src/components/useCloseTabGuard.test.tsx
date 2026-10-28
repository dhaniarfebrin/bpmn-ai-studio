import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useCloseTabGuard } from './useCloseTabGuard';

afterEach(cleanup);

function fireUnload() {
  const event = new Event('beforeunload', { cancelable: true });
  // jsdom has no BeforeUnloadEvent; a plain writable property stands in for returnValue.
  Object.defineProperty(event, 'returnValue', { writable: true, value: 'unset' });
  window.dispatchEvent(event);
  return event;
}

describe('useCloseTabGuard', () => {
  it('does not block closing while inactive', () => {
    renderHook(() => useCloseTabGuard(false));
    expect(fireUnload().defaultPrevented).toBe(false);
  });

  it('blocks closing while active and releases when it turns inactive', () => {
    const { rerender } = renderHook(({ active }) => useCloseTabGuard(active), {
      initialProps: { active: true },
    });
    const event = fireUnload();
    expect(event.defaultPrevented).toBe(true);
    expect((event as BeforeUnloadEvent).returnValue).toBe('');

    rerender({ active: false });
    expect(fireUnload().defaultPrevented).toBe(false);
  });

  it('releases on unmount', () => {
    const { unmount } = renderHook(() => useCloseTabGuard(true));
    unmount();
    expect(fireUnload().defaultPrevented).toBe(false);
  });
});
