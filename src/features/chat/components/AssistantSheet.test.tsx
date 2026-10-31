import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import type { ChatMessage } from '../types';
import { AssistantSheet } from './AssistantSheet';

beforeEach(() => {
  useAppStore.setState({ locale: 'en' });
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
});
