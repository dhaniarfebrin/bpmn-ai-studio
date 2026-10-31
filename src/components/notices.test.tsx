import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { t } from '@/i18n';
import { IssueSection, Notice, NoticeCard, NoticeProvider, NoticeSlots } from './notices';

afterEach(cleanup);

describe('notices', () => {
  it('renders a notice inline when there is no provider', () => {
    render(
      <Notice order={1}>
        <p>inline</p>
      </Notice>,
    );
    expect(screen.getByText('inline')).toBeDefined();
  });

  it('puts toasts in the stack and issues in one card that counts its sections', () => {
    render(
      <NoticeProvider>
        <NoticeSlots />
        <Notice order={1}>
          <NoticeCard tone="success" title="Done" testId="toast-a" dismissLabel="Close" onDismiss={() => {}} />
        </Notice>
        <Notice slot="issue" order={1}>
          <IssueSection testId="issue-a" title="First" />
        </Notice>
        <Notice slot="issue" order={2}>
          <IssueSection testId="issue-b" title="Second" onDismiss={() => {}} dismissLabel="Dismiss second" />
        </Notice>
      </NoticeProvider>,
    );
    expect(screen.getByTestId('notice-stack').contains(screen.getByTestId('toast-a'))).toBe(true);
    const banner = screen.getByTestId('issues-banner');
    expect(banner.contains(screen.getByTestId('issue-a'))).toBe(true);
    expect(banner.contains(screen.getByTestId('issue-b'))).toBe(true);
    expect(screen.getByText(t('issues.title', { n: 2 }))).toBeDefined();
    expect(screen.getByRole('button', { name: 'Dismiss second' })).toBeDefined();
  });

  it('hides the issues card when it has no sections and folds and unfolds it', () => {
    const { rerender } = render(
      <NoticeProvider>
        <NoticeSlots />
      </NoticeProvider>,
    );
    expect(screen.getByTestId('issues-banner').hidden).toBe(true);

    rerender(
      <NoticeProvider>
        <NoticeSlots />
        <Notice slot="issue" order={1}>
          <IssueSection testId="issue-a" title="First" />
        </Notice>
      </NoticeProvider>,
    );
    const toggle = screen.getByRole('button', { name: t('issues.collapse') });
    expect(screen.getByTestId('issues-banner').hidden).toBe(false);
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: t('issues.expand') }).getAttribute('aria-expanded')).toBe('false');
    // Folded, the section stays mounted so its own state survives.
    expect(screen.getByTestId('issue-a')).toBeDefined();
  });
});
