import { useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import type { RichGraph } from '@/lib/richGraphSchema';
import { BpmnModelerProvider, useBpmnModeler, type LayoutTidier } from './BpmnModelerContext';
import { TidyLayoutButton } from './TidyLayoutButton';

const graph = {
  version: 1,
  description: 'Order',
  meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: '', editHistory: [] },
  process: { id: 'P', name: 'Order', kind: 'process' },
  elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }],
  flows: [],
} as RichGraph;

// Stands in for the chat logic, which registers the tidier.
function Registered({ tidier }: { tidier: LayoutTidier }) {
  const { setLayoutTidier } = useBpmnModeler();
  useEffect(() => {
    setLayoutTidier(tidier);
  }, [setLayoutTidier, tidier]);
  return <TidyLayoutButton />;
}

const mount = (tidier: LayoutTidier) =>
  render(
    <BpmnModelerProvider>
      <Registered tidier={tidier} />
    </BpmnModelerProvider>,
  );
const button = () => screen.getByRole('button', { name: 'Tidy layout' });

beforeEach(() => useAppStore.setState({ locale: 'en', richGraph: graph, assistantBusy: false }));
afterEach(() => {
  cleanup();
  useAppStore.setState({ locale: 'en', richGraph: null, assistantBusy: false });
});

describe('TidyLayoutButton', () => {
  it('tidies on click', () => {
    const tidier = vi.fn(async () => undefined);
    mount(tidier);

    fireEvent.click(button());

    expect(tidier).toHaveBeenCalledOnce();
    expect(button().getAttribute('title')).toBe('Tidy layout');
  });

  it('is off while the assistant is busy, and says why', () => {
    useAppStore.setState({ assistantBusy: true });
    const tidier = vi.fn(async () => undefined);
    mount(tidier);

    expect((button() as HTMLButtonElement).disabled).toBe(true);
    expect(button().getAttribute('title')).toBe('Wait for the assistant to finish, or cancel it first');
  });

  it('is off without a diagram', () => {
    useAppStore.setState({ richGraph: null });
    mount(vi.fn(async () => undefined));

    expect((button() as HTMLButtonElement).disabled).toBe(true);
  });

  it('is off while a tidy runs, so a second click cannot start another', async () => {
    let finish: () => void = () => {};
    const tidier = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    mount(tidier);

    fireEvent.click(button());
    expect((button() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button());
    await act(async () => finish());

    expect(tidier).toHaveBeenCalledOnce();
    expect((button() as HTMLButtonElement).disabled).toBe(false);
  });

  it('speaks Indonesian', () => {
    useAppStore.setState({ locale: 'id' });
    mount(vi.fn(async () => undefined));

    expect(screen.getByRole('button', { name: 'Rapikan tata letak' })).toBeDefined();
  });
});
