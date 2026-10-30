import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FloatingPromptCard } from './FloatingPromptCard';

afterEach(cleanup);

function renderCard(usageLabel: string | null, costLabel: string | null) {
  return render(
    <FloatingPromptCard
      input=""
      setInput={vi.fn()}
      selectedModel=""
      setSelectedModel={vi.fn()}
      isLoading={false}
      isConfigured
      defaultModel="gpt-4.1-mini"
      availableModels={[]}
      modelListFallback={false}
      snapshotCount={0}
      canRedo={false}
      usageLabel={usageLabel}
      costLabel={costLabel}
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
    />,
  );
}

describe('FloatingPromptCard session cost', () => {
  it('shows the cost next to the token label with the approximation hint', () => {
    renderCard('150 tok', '≈ $0.05 this session');
    expect(screen.getByText('150 tok')).toBeTruthy();
    const cost = screen.getByText('≈ $0.05 this session');
    expect(cost.getAttribute('title')).toBe("Approximate. Your provider's billing page is the real number.");
  });

  it('shows no cost when the model has no verified price', () => {
    renderCard('150 tok', null);
    expect(screen.queryByText(/this session/)).toBeNull();
  });
});
