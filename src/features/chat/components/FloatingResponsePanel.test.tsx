import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import type { ChatMessage } from '../types';
import { FloatingResponsePanel } from './FloatingResponsePanel';

beforeEach(() => {
  useAppStore.setState({ locale: 'en' });
  Element.prototype.scrollIntoView = () => {};
});
afterEach(cleanup);

const user: ChatMessage = { role: 'user', display: 'make a process', payload: 'make a process' };
const reply: ChatMessage = { role: 'assistant', display: 'Done.', payload: '{}' };

function renderPanel(messages: ChatMessage[], isLoading = false) {
  const props = { messages, isLoading };
  const view = render(<FloatingResponsePanel {...props} />);
  return {
    ...view,
    update: (next: ChatMessage[]) => view.rerender(<FloatingResponsePanel messages={next} isLoading={false} />),
  };
}

// The panel opens in the next animation frame.
const nextFrame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

describe('FloatingResponsePanel', () => {
  it('shows nothing before there is a message', () => {
    renderPanel([]);
    expect(screen.queryByTestId('assistant-toggle')).toBeNull();
    expect(screen.queryByTestId('assistant-panel')).toBeNull();
  });

  it('shows a toggle while a request runs even without messages', () => {
    renderPanel([], true);
    expect(screen.getByTestId('assistant-toggle')).toBeTruthy();
  });

  it('keeps the panel closed for a user message and opens it for an assistant reply', async () => {
    const view = renderPanel([user]);
    await nextFrame();
    expect(screen.queryByTestId('assistant-panel')).toBeNull();
    expect(screen.getByTestId('assistant-toggle').getAttribute('aria-expanded')).toBe('false');

    view.update([user, reply]);
    await nextFrame();
    expect(screen.getByTestId('assistant-panel')).toBeTruthy();
    expect(screen.getByTestId('assistant-toggle').getAttribute('aria-expanded')).toBe('true');
  });

  it('flips aria-expanded and the label when toggled', () => {
    renderPanel([user, reply]);
    const toggle = screen.getByTestId('assistant-toggle');
    expect(toggle.getAttribute('aria-label')).toBe('Expand assistant panel');
    expect(toggle.getAttribute('aria-controls')).toBe('assistant-panel-body');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-label')).toBe('Hide assistant panel');
    expect(screen.getByRole('region', { name: 'Assistant' }).id).toBe('assistant-panel-body');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('collapses on Escape and returns focus to the toggle', () => {
    renderPanel([user, reply]);
    const toggle = screen.getByTestId('assistant-toggle');
    fireEvent.click(toggle);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Collapse panel' }), { key: 'Escape' });
    expect(screen.queryByTestId('assistant-panel')).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });
});
