import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import { FloatingPromptCard } from './FloatingPromptCard';

beforeEach(() => useAppStore.setState({ locale: 'en', assistantBusy: false }));
afterEach(() => {
  cleanup();
  useAppStore.setState({ assistantBusy: false });
});

function renderCard() {
  return render(
    <FloatingPromptCard
      input="hello"
      setInput={vi.fn()}
      selectedModel=""
      setSelectedModel={vi.fn()}
      isLoading={false}
      isConfigured
      defaultModel="gpt-4.1-mini"
      availableModels={[]}
      modelListFallback={false}
      snapshotCount={1}
      canRedo
      usageLabel={null}
      costLabel={null}
      onRestore={vi.fn()}
      onRedo={vi.fn()}
      onSubmit={vi.fn()}
      inputRef={{ current: null }}
      attachment={null}
      vision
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

const controls = () => [
  screen.getByRole('textbox'),
  screen.getByRole('button', { name: 'Send prompt' }),
  screen.getByRole('button', { name: /Undo last AI change/ }),
  screen.getByRole('button', { name: /Redo AI change/ }),
];

// The canvas toolbar's Tidy layout holds the assistant without a request running.
describe('FloatingPromptCard while the assistant is busy', () => {
  it('is usable when nothing holds the assistant', () => {
    renderCard();
    expect(controls().map((control) => (control as HTMLButtonElement).disabled)).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });

  it('locks input, send, undo and redo, and shows no Cancel for work it cannot cancel', () => {
    useAppStore.setState({ assistantBusy: true });
    renderCard();

    expect(controls().map((control) => (control as HTMLButtonElement).disabled)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });
});
