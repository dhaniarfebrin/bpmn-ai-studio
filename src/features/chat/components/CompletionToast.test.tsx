import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n';
import { CompletionToast } from './CompletionToast';

afterEach(cleanup);

describe('CompletionToast', () => {
  it('shows the success check for an applied edit', () => {
    const { container } = render(
      <CompletionToast notice={{ id: 1, kind: 'diagram-updated', title: 'Updated' }} onDismiss={() => {}} />,
    );
    expect(container.querySelector('[data-icon="success"]')).not.toBeNull();
  });

  it('never shows the success check when nothing changed', () => {
    const { container } = render(
      <CompletionToast notice={{ id: 1, kind: 'no-change', title: 'Nothing changed' }} onDismiss={() => {}} />,
    );
    expect(container.querySelector('[data-icon="success"]')).toBeNull();
    expect(container.querySelector('[data-icon="info"]')).not.toBeNull();
    expect(container.innerHTML).not.toContain('emerald');
  });

  const done = { id: 1, kind: 'diagram-updated', title: 'Updated', detail: 'Added a service task.' } as const;

  it('says only what happened while the Assistant is in view', () => {
    render(<CompletionToast notice={done} assistantOpen onOpenAssistant={() => {}} onDismiss={() => {}} />);
    expect(screen.getByText('Updated')).toBeDefined();
    expect(screen.queryByText(done.detail)).toBeNull();
    expect(screen.queryByRole('button', { name: t('chat.toastView') })).toBeNull();
  });

  it('carries the reply and a way to open the Assistant when it is out of view', () => {
    const open = vi.fn();
    render(<CompletionToast notice={done} assistantOpen={false} onOpenAssistant={open} onDismiss={() => {}} />);
    expect(screen.getByText(done.detail)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: t('chat.toastView') }));
    expect(open).toHaveBeenCalledTimes(1);
  });
});
