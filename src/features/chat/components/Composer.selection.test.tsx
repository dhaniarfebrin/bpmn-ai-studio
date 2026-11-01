import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import type { ImageAttachment } from '../imageAttachment';
import { Composer } from './Composer';

beforeEach(() => useAppStore.setState({ locale: 'en', assistantBusy: false }));
afterEach(cleanup);

const items = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `e${i}`, label: `Step ${i}` }));

function renderCard(
  props: { selection?: { id: string; label: string }[]; onDeselect?: (id: string) => void; attachment?: ImageAttachment | null; isLoading?: boolean; contextHint?: string } = {},
) {
  return render(
    <Composer
      input=""
      setInput={vi.fn()}
      selectedModel=""
      setSelectedModel={vi.fn()}
      isLoading={props.isLoading ?? false}
      isConfigured
      defaultModel="gpt-6-luna"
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
      attachment={props.attachment ?? null}
      vision
      onAttach={vi.fn()}
      onRemoveAttachment={vi.fn()}
      selection={props.selection}
      onDeselect={props.onDeselect}
      contextHint={props.contextHint}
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

describe('Composer selection chips', () => {
  it('shows nothing, and the usual placeholder, without a selection', () => {
    renderCard();
    expect(screen.queryByTestId('selection-chips')).toBeNull();
    expect(screen.getByPlaceholderText('Describe a process in your own words…')).toBeTruthy();
  });

  it('shows one chip per item with the Selected label, and switches the placeholder', () => {
    renderCard({ selection: items(2) });
    const row = screen.getByTestId('selection-chips');
    expect(within(row).getByText('Selected')).toBeTruthy();
    expect(within(row).getByText('Step 0')).toBeTruthy();
    expect(within(row).getByText('Step 1')).toBeTruthy();
    expect(screen.getByPlaceholderText('Ask about or change the selected item…')).toBeTruthy();
  });

  it('shows three chips and a +N chip that lists the rest', () => {
    renderCard({ selection: items(5) });
    const row = screen.getByTestId('selection-chips');
    expect(within(row).queryByText('Step 3')).toBeNull();
    const more = within(row).getByText('+2');
    expect(more.getAttribute('title')).toBe('Step 3, Step 4');
  });

  it('deselects an item through its X', () => {
    const onDeselect = vi.fn();
    renderCard({ selection: items(2), onDeselect });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Step 1 from the request' }));
    expect(onDeselect).toHaveBeenCalledWith('e1');
  });

  it('disables the X while a request runs', () => {
    renderCard({ selection: items(1), isLoading: true });
    expect((screen.getByRole('button', { name: 'Remove Step 0 from the request' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('hides the chips and keeps the usual placeholder while an image is attached', () => {
    renderCard({ selection: items(2), attachment: { name: 'a.png', mediaType: 'image/png', dataUrl: 'data:' } as ImageAttachment });
    expect(screen.queryByTestId('selection-chips')).toBeNull();
    expect(screen.getByPlaceholderText('Describe a process in your own words…')).toBeTruthy();
  });

  it('reads in Indonesian', () => {
    useAppStore.setState({ locale: 'id' });
    renderCard({ selection: items(1) });
    expect(screen.getByText('Dipilih')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Hapus Step 0 dari permintaan' })).toBeTruthy();
  });

  it('shows the open decision as a quiet hint, not as a chip, and keeps the usual placeholder', () => {
    renderCard({ contextHint: 'Risk level' });
    expect(screen.getByTestId('selection-context').textContent).toBe('In: Risk level');
    expect(screen.queryByTestId('selection-chips')).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
    expect(screen.getByPlaceholderText('Describe a process in your own words…')).toBeTruthy();
  });

  it('shows no hint next to chips, while an image is attached, or without one', () => {
    const view = renderCard({ contextHint: 'Risk level', selection: items(1) });
    expect(screen.queryByTestId('selection-context')).toBeNull();
    view.unmount();
    renderCard({ contextHint: 'Risk level', attachment: { name: 'a.png', mediaType: 'image/png', dataUrl: 'data:' } as ImageAttachment });
    expect(screen.queryByTestId('selection-context')).toBeNull();
    cleanup();
    renderCard();
    expect(screen.queryByTestId('selection-context')).toBeNull();
  });

  it('reads the hint in Indonesian', () => {
    useAppStore.setState({ locale: 'id' });
    renderCard({ contextHint: 'Risiko' });
    expect(screen.getByTestId('selection-context').textContent).toBe('Di: Risiko');
  });
});
