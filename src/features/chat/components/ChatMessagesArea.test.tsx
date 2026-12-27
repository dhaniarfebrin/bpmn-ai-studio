import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDmnStore } from '@/features/dmn/dmnStore';
import { useFormsStore } from '@/features/forms/formsStore';
import { useAppStore } from '@/store/useAppStore';
import type { ChatMessage } from '../types';
import { ChatMessagesArea } from './ChatMessagesArea';

beforeEach(() => {
  useAppStore.setState({ locale: 'en' });
  useDmnStore.setState(useDmnStore.getInitialState());
  useFormsStore.setState({ workspaceOpen: false });
  useAppStore.setState({ activeFormTaskId: null });
});
afterEach(cleanup);

const ref = { current: null };
const draw = (messages: ChatMessage[], extra: Partial<React.ComponentProps<typeof ChatMessagesArea>> = {}) =>
  render(<ChatMessagesArea messages={messages} isLoading={false} messagesEndRef={ref} {...extra} />);

const change = (n: number) => ({ kind: 'added' as const, text: `Added step "S${n}"` });

describe('ChatMessagesArea', () => {
  it('shows the draft in the loading row, outside the status line', () => {
    draw([], { isLoading: true, draft: 'The manager **approves**' });
    expect(screen.getByText('approves').tagName).toBe('STRONG');
    expect(screen.getByRole('status').textContent).not.toContain('manager');
  });

  it('shows the greeting before any message', () => {
    draw([]);
    expect(screen.getByText(/BPMN AI Assistant/)).toBeTruthy();
  });

  it('keeps the You and AI labels for screen readers only', () => {
    draw([
      { role: 'user', display: 'hello', payload: 'hello' },
      { role: 'assistant', display: 'hi', payload: 'hi' },
    ]);
    expect(screen.getByText('You').className).toContain('sr-only');
    expect(screen.getByText('AI').className).toContain('sr-only');
  });

  it('renders dash lines as a list and **bold** as emphasis', () => {
    draw([{ role: 'assistant', display: 'Plan:\n- **Intake**: collect\n- Review', payload: 'x' }]);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('Intake').tagName).toBe('STRONG');
    expect(screen.getByText('Plan:')).toBeTruthy();
  });

  it('renders a pipe table as a table, with the text around it kept', () => {
    draw([
      {
        role: 'assistant',
        display:
          'Checked:\n\n| Gateway | Result |\n|:--|---|\n| **Design ok?** | Fine \\| clear<br>Keep it |\n| Stock ok? |\n\nDone.',
        payload: 'x',
      },
    ]);
    expect(screen.getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Gateway', 'Result']);
    expect(screen.getAllByRole('cell').map((c) => c.textContent)).toEqual(['Design ok?', 'Fine | clear\nKeep it', 'Stock ok?', '']);
    expect(screen.getByText('Design ok?').tagName).toBe('STRONG');
    expect(screen.getByText('Checked:').tagName).toBe('P');
    expect(screen.getByText('Done.').tagName).toBe('P');
  });

  it('keeps a line with a pipe but no table under it as text', () => {
    draw([{ role: 'assistant', display: 'Use A | B here\n---\nNext', payload: 'x' }]);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('Use A | B here')).toBeTruthy();
  });

  it('shows 3 changes and reveals the rest on demand', () => {
    draw([{ role: 'assistant', display: 'Done', payload: 'x', changes: [1, 2, 3, 4, 5].map(change) }]);
    expect(screen.getByText('5 changes')).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 5' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('uses the singular for one change and collapses the list', () => {
    draw([{ role: 'assistant', display: 'Done', payload: 'x', changes: [change(1)] }]);
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull();
    const header = screen.getByRole('button', { name: '1 change' });
    expect(header.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(header);
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('notes a cancelled request under the question', () => {
    draw([{ role: 'user', display: 'slow one', payload: 'slow one', cancelled: true }]);
    expect(screen.getByText('Cancelled.')).toBeTruthy();
  });

  it('lets only the latest clarify question take a pick', () => {
    const onPick = vi.fn();
    const clarify = (options: string[]): ChatMessage => ({
      role: 'assistant',
      display: 'Which?',
      payload: 'Which?',
      clarify: { prompt: 'rename', options },
    });
    draw([clarify(['Old']), { role: 'user', display: 'x', payload: 'x' }, clarify(['Customer'])], { onPickOption: onPick });
    expect((screen.getByRole('button', { name: 'Old' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Customer' }));
    expect(onPick).toHaveBeenCalledWith('rename', 'Customer');
  });

  it('shows the progress next to the generating line', () => {
    draw([{ role: 'user', display: 'go', payload: 'go' }], { isLoading: true, progress: '3s' });
    expect(screen.getByRole('status').textContent).toContain('Generating response');
    expect(screen.getByRole('status').textContent).toContain('3s');
  });

  it('shows what a user message was about, three labels and a +N', () => {
    draw([
      { role: 'user', display: 'delete these', payload: 'delete these', selection: ['A', 'B', 'C', 'D', 'E'] },
      { role: 'user', display: 'plain', payload: 'plain' },
    ]);
    const rows = screen.getAllByTestId('message-selection');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('ABC');
    expect(rows[0].textContent).toContain('+2');
    expect(rows[0].getAttribute('title')).toBe('A, B, C, D, E');
  });

  it('offers "View table" on a reply about a decision: opens the workspace on it', () => {
    draw([{ role: 'assistant', display: 'Added the table.', payload: 'x', openDecision: 'fresh' }]);
    fireEvent.click(screen.getByRole('button', { name: 'View table' }));
    expect(useDmnStore.getState()).toMatchObject({ workspaceOpen: true, focusId: 'fresh' });
  });

  it('with the workspace already open, "View table" opens the view in the editor', () => {
    const open = vi.fn();
    useDmnStore.setState({ workspaceOpen: true, api: { open, undo: vi.fn(), redo: vi.fn(), flush: vi.fn(), setDecisionId: vi.fn(), deselect: vi.fn() } });
    draw([{ role: 'assistant', display: 'Changed the table.', payload: 'x', openDecision: 'risk' }]);
    fireEvent.click(screen.getByRole('button', { name: 'View table' }));
    expect(open).toHaveBeenCalledWith('risk');
  });

  it('shows no "View table" on an ordinary reply', () => {
    draw([{ role: 'assistant', display: 'Hi', payload: 'x' }]);
    expect(screen.queryByRole('button', { name: 'View table' })).toBeNull();
  });

  it('offers "Open form" on a reply about a form change: opens the workspace on that task', () => {
    draw([{ role: 'assistant', display: 'Added Email.', payload: 'x', openForm: 'task_review' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Open form' }));
    expect(useAppStore.getState().activeFormTaskId).toBe('task_review');
    expect(useFormsStore.getState().workspaceOpen).toBe(true);
  });

  it('offers "Review" instead on a reply about an AI draft, and opens the same form', () => {
    draw([{ role: 'assistant', display: 'Draft ready.', payload: 'x', openForm: 'task_fill', openFormReview: true }]);
    expect(screen.queryByRole('button', { name: 'Open form' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    expect(useAppStore.getState().activeFormTaskId).toBe('task_fill');
    expect(useFormsStore.getState().workspaceOpen).toBe(true);
  });

  it('shows no form button on an ordinary reply', () => {
    draw([{ role: 'assistant', display: 'Hi', payload: 'x' }]);
    expect(screen.queryByTestId('chat-open-form')).toBeNull();
  });

  it('shows the drawing status with a Skip button while a reveal plays, in place of the loading row', () => {
    const skip = vi.fn();
    draw([{ role: 'user', display: 'hi', payload: 'hi' }], { isLoading: true, revealStatus: 'Drawing Review…', onSkipReveal: skip });
    expect(screen.getByTestId('reveal-status').textContent).toContain('Drawing Review…');
    expect(screen.queryByText('Generating response...')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(skip).toHaveBeenCalledTimes(1);
  });

  it('hides the status text from screen readers but keeps the button', () => {
    draw([], { revealStatus: 'Drawing Review…' });
    expect(screen.getByText('Drawing Review…').getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByRole('button', { name: 'Skip' }).closest('[aria-hidden="true"]')).toBeNull();
  });

  it('shows the loading row, and no status row, without a reveal', () => {
    draw([], { isLoading: true });
    expect(screen.queryByTestId('reveal-status')).toBeNull();
    expect(screen.getByText('Generating response...')).toBeTruthy();
  });
});

describe('ChatMessagesArea suggestions', () => {
  const answer: ChatMessage = {
    role: 'assistant',
    display: 'Add a rejection path.',
    payload: 'Add a rejection path.',
    suggestions: ['Add a rejection path after Approve', 'Add a timer to Review'],
  };

  it('renders one button per suggestion and sends the text on a click', () => {
    const onPickSuggestion = vi.fn();
    draw([answer], { onPickSuggestion });
    expect(screen.getAllByTestId('chat-suggestion')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Add a rejection path after Approve' }));
    expect(onPickSuggestion).toHaveBeenCalledWith('Add a rejection path after Approve');
  });

  it('keeps the buttons of an older answer inert', () => {
    draw([answer, { role: 'user', display: 'thanks', payload: 'thanks' }], { onPickSuggestion: vi.fn() });
    for (const button of screen.getAllByTestId('chat-suggestion')) expect((button as HTMLButtonElement).disabled).toBe(true);
  });
});
