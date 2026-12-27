import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import type { ChatMessage } from '../types';
import { AssistantSheet } from './AssistantSheet';

beforeEach(() => {
  useAppStore.setState({ locale: 'en', assistantWidth: null, assistantReading: false });
  document.documentElement.removeAttribute('style');
  window.innerWidth = 1600;
  Element.prototype.scrollIntoView = () => {};
});
afterEach(cleanup);

const user: ChatMessage = { role: 'user', display: 'make a process', payload: 'make a process' };
const reply: ChatMessage = { role: 'assistant', display: 'Done.', payload: '{}' };

function renderSheet(props: Partial<React.ComponentProps<typeof AssistantSheet>> = {}) {
  const handlers = { onOpen: vi.fn(), onClose: vi.fn(), onAskAi: vi.fn() };
  const view = render(
    <AssistantSheet
      open
      forced={false}
      narrow={false}
      unread={false}
      shortcutLabel="Ctrl+K"
      messages={[user, reply]}
      isLoading={false}
      showExamples={false}
      onPickOption={vi.fn()}
      onPickExample={vi.fn()}
      onTemplate={vi.fn()}
      {...handlers}
      {...props}
    >
      <div data-testid="prompt-card">composer</div>
    </AssistantSheet>,
  );
  return { ...view, ...handlers };
}

describe('AssistantSheet', () => {
  it('holds the conversation and the docked composer in one region', () => {
    renderSheet();
    const region = screen.getByRole('region', { name: 'Assistant' });
    expect(region.id).toBe('assistant-panel-body');
    expect(region.contains(screen.getByTestId('prompt-card'))).toBe(true);
    expect(region.contains(screen.getByText('Done.'))).toBe(true);
  });

  it('offers examples instead of the conversation on an empty start', () => {
    renderSheet({ messages: [], showExamples: true, forced: true });
    expect(screen.getByText('What process do you want to map?')).toBeTruthy();
    expect(screen.queryByText(/Hello! I'm your BPMN AI Assistant/)).toBeNull();
  });

  it('minimizes from the header button and on Escape, and returns focus to the rail', () => {
    const view = renderSheet();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse panel' }));
    expect(view.onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(view.container.querySelector('[aria-label="Expand assistant panel"]'));
    fireEvent.keyDown(screen.getByTestId('prompt-card'), { key: 'Escape' });
    expect(view.onClose).toHaveBeenCalledTimes(2);
  });

  it('follows the draft, stops once the user scrolls up, and resumes at the bottom or on a send', () => {
    const scrollTo = vi.fn();
    // The same array between renders, as the hook's state is while a draft grows.
    const asked = [user];
    const sheet = (props: Partial<React.ComponentProps<typeof AssistantSheet>>) => (
      <AssistantSheet
        open
        forced={false}
        narrow={false}
        unread={false}
        shortcutLabel="Ctrl+K"
        messages={asked}
        isLoading
        showExamples={false}
        onOpen={vi.fn()}
        onClose={vi.fn()}
        onAskAi={vi.fn()}
        onPickOption={vi.fn()}
        onPickExample={vi.fn()}
        onTemplate={vi.fn()}
        {...props}
      >
        <div />
      </AssistantSheet>
    );
    const view = render(sheet({}));
    const list = view.container.querySelector('.assistant-scroll') as HTMLElement;
    let top = 600;
    Object.defineProperties(list, {
      scrollHeight: { get: () => 1000 },
      clientHeight: { get: () => 400 },
      scrollTop: { get: () => top },
      scrollTo: { value: scrollTo },
    });
    const scroll = (next: number) => {
      top = next;
      fireEvent.scroll(list);
    };
    scroll(600);

    view.rerender(sheet({ draft: 'One' }));
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 1000, behavior: 'instant' });
    scrollTo.mockClear();
    scroll(300);
    view.rerender(sheet({ draft: 'One two' }));
    view.rerender(sheet({ messages: [user, reply], isLoading: false }));
    expect(scrollTo).not.toHaveBeenCalled();

    scroll(600);
    view.rerender(sheet({ draft: 'One two three' }));
    expect(scrollTo).toHaveBeenCalled();

    scroll(300);
    scrollTo.mockClear();
    const askedAgain = [user, reply, user];
    view.rerender(sheet({ messages: askedAgain }));
    expect(scrollTo).toHaveBeenCalled();

    // The next piece of text can come before the browser reports the scroll.
    scroll(600);
    scrollTo.mockClear();
    top = 300;
    view.rerender(sheet({ messages: askedAgain, draft: 'One two three four' }));
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('cannot be minimized while forced open', () => {
    const view = renderSheet({ forced: true });
    expect(screen.queryByRole('button', { name: 'Collapse panel' })).toBeNull();
    fireEvent.keyDown(screen.getByTestId('prompt-card'), { key: 'Escape' });
    expect(view.onClose).not.toHaveBeenCalled();
  });

  it('shows a pill with open and Ask AI while minimized', () => {
    const view = renderSheet({ open: false, unread: true });
    expect(screen.getByTestId('assistant-dock').getAttribute('data-open')).toBe('false');
    fireEvent.click(view.container.querySelector('[aria-label="Expand assistant panel"]')!);
    expect(view.onOpen).toHaveBeenCalledTimes(1);
    const ask = view.container.querySelector('[aria-label="Ask AI"]') as HTMLButtonElement;
    expect(ask.title).toBe('Ask AI (Ctrl+K)');
    fireEvent.click(ask);
    expect(view.onAskAi).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('img', { name: 'New reply' })).toBeTruthy();
  });

  it('draws a scrim only for the open drawer, and a click on it closes the drawer', () => {
    const view = renderSheet({ narrow: true });
    fireEvent.click(screen.getByTestId('assistant-scrim'));
    expect(view.onClose).toHaveBeenCalledTimes(1);
    view.rerender(
      <AssistantSheet
        open={false}
        forced={false}
        narrow
        unread={false}
        shortcutLabel="Ctrl+K"
        messages={[]}
        isLoading={false}
        showExamples={false}
        onOpen={vi.fn()}
        onClose={vi.fn()}
        onAskAi={vi.fn()}
        onPickOption={vi.fn()}
        onPickExample={vi.fn()}
        onTemplate={vi.fn()}
      >
        <div />
      </AssistantSheet>,
    );
    expect(screen.queryByTestId('assistant-scrim')).toBeNull();
  });

  const leftWidth = () => document.documentElement.style.getPropertyValue('--left-w');
  const handle = () => screen.getByRole('separator', { name: 'Resize Assistant panel' });
  const stored = () => useAppStore.getState().assistantWidth;

  it('resizes from the keyboard within the limits, and double-click restores the default', () => {
    const view = renderSheet();
    expect(leftWidth()).toBe('');
    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    expect(stored()).toBe(376);
    expect(leftWidth()).toBe('376px');
    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    expect(stored()).toBe(360);
    fireEvent.keyDown(handle(), { key: 'End' });
    expect(stored()).toBe(560);
    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    expect(stored()).toBe(560);
    expect(handle().getAttribute('aria-valuenow')).toBe('560');
    fireEvent.keyDown(handle(), { key: 'Home' });
    expect(stored()).toBe(320);
    fireEvent.doubleClick(handle());
    expect(stored()).toBeNull();
    expect(leftWidth()).toBe('');
    fireEvent.keyDown(handle(), { key: 'End' });
    view.unmount();
    expect(leftWidth()).toBe('');
  });

  it('clamps the applied width when the window shrinks, keeping the choice', () => {
    useAppStore.setState({ assistantWidth: 560 });
    renderSheet();
    expect(leftWidth()).toBe('560px');
    act(() => {
      window.innerWidth = 1100;
      window.dispatchEvent(new Event('resize'));
    });
    expect(leftWidth()).toBe('440px');
    expect(handle().getAttribute('aria-valuemax')).toBe('440');
    expect(stored()).toBe(560);
  });

  it('drags the width, and stores it only on release', () => {
    renderSheet();
    fireEvent.pointerDown(handle(), { button: 0, clientX: 372, pointerId: 1 });
    fireEvent.pointerMove(handle(), { clientX: 472, pointerId: 1 });
    expect(leftWidth()).toBe('460px');
    expect(document.documentElement.dataset.resizing).toBe('true');
    expect(stored()).toBeNull();
    fireEvent.pointerUp(handle(), { pointerId: 1 });
    expect(stored()).toBe(460);
    expect(document.documentElement.dataset.resizing).toBeUndefined();
  });

  it('toggles reading mode, and Escape leaves it before minimizing', () => {
    useAppStore.setState({ assistantWidth: 400 });
    const view = renderSheet();
    fireEvent.click(screen.getByRole('button', { name: 'Widen for reading' }));
    expect(screen.getByTestId('assistant-dock').getAttribute('data-reading')).toBe('true');
    expect(screen.getByRole('button', { name: 'Back to normal width' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('separator')).toBeNull();
    expect(leftWidth()).toBe('400px');
    fireEvent.keyDown(screen.getByTestId('prompt-card'), { key: 'Escape' });
    expect(useAppStore.getState().assistantReading).toBe(false);
    expect(view.onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByTestId('prompt-card'), { key: 'Escape' });
    expect(view.onClose).toHaveBeenCalledTimes(1);
  });

  it('leaves reading mode on Escape even while forced open', () => {
    useAppStore.setState({ assistantReading: true });
    renderSheet({ forced: true });
    fireEvent.keyDown(screen.getByTestId('prompt-card'), { key: 'Escape' });
    expect(useAppStore.getState().assistantReading).toBe(false);
  });

  it('ignores both choices in the drawer', () => {
    useAppStore.setState({ assistantWidth: 500, assistantReading: true });
    renderSheet({ narrow: true });
    expect(screen.queryByRole('separator')).toBeNull();
    expect(screen.queryByRole('button', { name: /reading|normal width/i })).toBeNull();
    expect(screen.getByTestId('assistant-dock').getAttribute('data-reading')).toBe('false');
    expect(leftWidth()).toBe('');
  });
});
