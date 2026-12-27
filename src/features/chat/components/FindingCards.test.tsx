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
});
afterEach(cleanup);

const finding = { elementId: 'task_review', name: 'Review', problem: 'No reject path', fix: 'Add a rejection path' };
const answer = (findings: ChatMessage['findings']): ChatMessage => ({ role: 'assistant', display: 'Check.', payload: 'x', findings });

const draw = (messages: ChatMessage[], onShow = vi.fn(() => true), onApply = vi.fn()) => {
  render(
    <ChatMessagesArea messages={messages} isLoading={false} messagesEndRef={{ current: null }} onShowStep={onShow} onApplyFinding={onApply} />,
  );
  return { onShow, onApply };
};
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

describe('FindingCards', () => {
  it('shows the step and applies the fix, then reads "Apply again"', () => {
    const { onShow, onApply } = draw([answer([finding])]);
    fireEvent.click(button('Show on diagram: Review'));
    expect(onShow).toHaveBeenCalledWith('task_review');
    fireEvent.click(button('Apply: Review'));
    expect(onApply).toHaveBeenCalledWith(finding);
    expect(button('Apply again: Review').textContent).toBe('Apply again');
  });

  it('offers Apply only on the newest message with findings, also after other replies', () => {
    draw([answer([finding]), answer([{ problem: 'No end', fix: 'Add an end' }]), { role: 'assistant', display: 'ok', payload: 'ok' }]);
    expect(screen.getAllByRole('button', { name: /^Apply/ })).toHaveLength(1);
    // The finding with an unknown step has no Show button.
    expect(screen.getAllByRole('button', { name: /^Show/ })).toHaveLength(1);
  });

  it('says so when the step is gone', async () => {
    draw([answer([finding])], vi.fn(() => false));
    fireEvent.click(button('Show on diagram: Review'));
    expect(await screen.findByText('This step is no longer in the diagram')).toBeTruthy();
  });

  it('disables both buttons while a workspace covers the canvas', () => {
    useFormsStore.setState({ workspaceOpen: true });
    draw([answer([finding])]);
    expect(button('Show on diagram: Review').disabled).toBe(true);
    expect(button('Apply: Review').disabled).toBe(true);
  });
});
