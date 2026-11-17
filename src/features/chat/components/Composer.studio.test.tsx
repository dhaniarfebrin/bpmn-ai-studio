import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Composer } from './Composer';
import { StudioLimitError } from '@/lib/providerErrors';

afterEach(cleanup);

function renderCard(extra: Partial<React.ComponentProps<typeof Composer>>) {
  return render(
    <Composer
      input=""
      setInput={vi.fn()}
      selectedModel=""
      setSelectedModel={vi.fn()}
      isLoading={false}
      isConfigured
      defaultModel="deepseek-flash"
      availableModels={[]}
      modelListFallback={false}
      snapshotCount={0}
      canRedo={false}
      usageLabel={null}
      costLabel={null}
      onRestore={vi.fn()}
      onRedo={vi.fn()}
      onSubmit={vi.fn()}
      inputRef={{ current: null }}
      attachment={null}
      vision={false}
      onAttach={vi.fn()}
      onRemoveAttachment={vi.fn()}
      error={null}
      renderError={null}
      blockedMessage={null}
      lastFailedInput={null}
      onRetry={vi.fn()}
      onDismissError={vi.fn()}
      onDismissRenderError={vi.fn()}
      onDismissBlocked={vi.fn()}
      {...extra}
    />,
  );
}

describe('Composer with Studio AI', () => {
  it('shows the server counter', () => {
    renderCard({ studioLeft: { remaining: 17, limit: 20 } });
    expect(screen.getByTestId('studio-quota').textContent).toBe('17 of 20 AI messages left today');
  });

  it('shows no counter off Studio', () => {
    renderCard({});
    expect(screen.queryByTestId('studio-quota')).toBeNull();
  });

  it('a limit error offers the own-key wizard; other errors do not', () => {
    const open = vi.fn();
    renderCard({ error: new StudioLimitError('limit reached'), onOpenConnect: open });
    fireEvent.click(screen.getByRole('button', { name: 'Use my own key' }));
    expect(open).toHaveBeenCalledTimes(1);
    cleanup();
    renderCard({ error: new Error('boom'), onOpenConnect: open });
    expect(screen.queryByRole('button', { name: 'Use my own key' })).toBeNull();
  });
});
