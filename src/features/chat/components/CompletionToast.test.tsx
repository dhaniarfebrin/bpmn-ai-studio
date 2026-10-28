import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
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
});
