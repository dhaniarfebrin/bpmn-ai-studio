import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { t } from '@/i18n';
import { IssuesChip } from './IssuesChip';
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

  it('hides the issues popover and chip when there are no sections, and the chip folds and unfolds the popover', () => {
    const { rerender } = render(
      <NoticeProvider>
        <IssuesChip />
        <NoticeSlots />
      </NoticeProvider>,
    );
    expect(screen.getByTestId('issues-banner').hidden).toBe(true);
    expect(screen.queryByTestId('issues-chip')).toBeNull();

    rerender(
      <NoticeProvider>
        <IssuesChip />
        <NoticeSlots />
        <Notice slot="issue" order={1}>
          <IssueSection testId="issue-a" title="First" />
        </Notice>
      </NoticeProvider>,
    );
    const chip = screen.getByTestId('issues-chip');
    expect(chip.textContent).toBe(t('issues.title', { n: 1 }));
    expect(chip.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('issues-banner').hidden).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: t('issues.collapse') }));
    expect(screen.getByTestId('issues-banner').hidden).toBe(true);
    expect(chip.getAttribute('aria-expanded')).toBe('false');
    // Folded, the section stays mounted so its own state survives.
    expect(screen.getByTestId('issue-a')).toBeDefined();
    fireEvent.click(chip);
    expect(screen.getByTestId('issues-banner').hidden).toBe(false);
  });

  it('names the chip after the only issue when that issue has a label, and opens the popover again for a new issue', () => {
    const { rerender } = render(
      <NoticeProvider>
        <IssuesChip />
        <NoticeSlots />
        <Notice slot="issue" order={1} label="2 placeholders">
          <IssueSection testId="issue-a" title="First" />
        </Notice>
      </NoticeProvider>,
    );
    expect(screen.getByTestId('issues-chip').textContent).toBe('2 placeholders');
    fireEvent.click(screen.getByTestId('issues-chip'));
    expect(screen.getByTestId('issues-banner').hidden).toBe(true);

    rerender(
      <NoticeProvider>
        <IssuesChip />
        <NoticeSlots />
        <Notice slot="issue" order={1} label="2 placeholders">
          <IssueSection testId="issue-a" title="First" />
        </Notice>
        <Notice slot="issue" order={2}>
          <IssueSection testId="issue-b" title="Second" />
        </Notice>
      </NoticeProvider>,
    );
    expect(screen.getByTestId('issues-chip').textContent).toBe(t('issues.title', { n: 2 }));
    expect(screen.getByTestId('issues-banner').hidden).toBe(false);
  });

  it('counts the items of every section in the header and the chip, not the sections', () => {
    render(
      <NoticeProvider>
        <IssuesChip />
        <NoticeSlots />
        <Notice slot="issue" order={1} label="5 engine checks" count={5}>
          <IssueSection testId="issue-a" title="Engine checks (5)" />
        </Notice>
        <Notice slot="issue" order={2} label="2 placeholders" count={2}>
          <IssueSection testId="issue-b" title="2 placeholders" />
        </Notice>
      </NoticeProvider>,
    );
    expect(screen.getByTestId('issues-chip').textContent).toBe(t('issues.title', { n: 7 }));
    expect(screen.getByTestId('issues-banner').textContent).toContain(t('issues.title', { n: 7 }));
  });
});
