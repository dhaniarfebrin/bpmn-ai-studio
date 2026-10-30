import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import type { Vision } from '@/lib/modelCatalog';
import type { ModelOption } from '@/lib/providerModels';
import { FloatingPromptCard } from './FloatingPromptCard';

beforeEach(() => useAppStore.setState({ locale: 'en', assistantBusy: false }));
afterEach(cleanup);

function renderCard(vision: Vision, availableModels: ModelOption[] = [], blockedMessage: string | null = null) {
  return render(
    <FloatingPromptCard
      input=""
      setInput={vi.fn()}
      selectedModel=""
      setSelectedModel={vi.fn()}
      isLoading={false}
      isConfigured
      defaultModel="gpt-6-luna"
      availableModels={availableModels}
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
      vision={vision}
      onAttach={vi.fn()}
      onRemoveAttachment={vi.fn()}
      error={null}
      renderError={null}
      blockedMessage={blockedMessage}
      lastFailedInput={null}
      onRetry={vi.fn()}
      onDismissError={vi.fn()}
      onDismissRenderError={vi.fn()}
      onDismissBlocked={vi.fn()}
    />,
  );
}

const attach = () => screen.getByRole('button', { name: 'Attach image' }) as HTMLButtonElement;

describe('FloatingPromptCard image attach by model', () => {
  it('is enabled when the model takes images', () => {
    renderCard(true);
    expect(attach().disabled).toBe(false);
    expect(attach().title).toBe('Attach an image of a process');
  });

  it('is disabled with the model reason when the model does not take images', () => {
    renderCard(false);
    expect(attach().disabled).toBe(true);
    expect(attach().title).toBe('This model does not accept images. Choose another model.');
  });

  it('stays enabled with a warning when it is not known', () => {
    renderCard('unknown');
    expect(attach().disabled).toBe(false);
    expect(attach().title).toMatch(/^Not sure this model accepts images/);
  });

  it('suffixes the model labels with images and deprecated', () => {
    renderCard(true, [
      { id: 'a', label: 'Alpha', vision: true },
      { id: 'b', label: 'Beta', vision: false, deprecated: true },
      { id: 'c', label: 'Gamma', vision: 'unknown' },
    ]);
    expect(screen.getByRole('option', { name: 'Alpha · images' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Beta · deprecated' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Gamma' })).toBeTruthy();
  });
});

describe('FloatingPromptCard blocked send', () => {
  it('titles the banner "Can\'t send", not as a render warning', () => {
    renderCard(false, [], 'The selected model (x) does not accept images.');
    expect(screen.getByText("Can't send")).toBeTruthy();
    expect(screen.getByText('The selected model (x) does not accept images.')).toBeTruthy();
    expect(screen.queryByText('Diagram Render Warning')).toBeNull();
  });
});
