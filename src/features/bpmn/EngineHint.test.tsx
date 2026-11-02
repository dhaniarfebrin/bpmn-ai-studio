import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/store/useAppStore';
import type { RichGraph } from '@/lib/richGraphSchema';
import { EngineHint } from './EngineHint';

const changeTarget = vi.fn();
let canvasReady = true;
vi.mock('./BpmnModelerContext', () => ({
  useBpmnModeler: () => ({ changeTarget, canvasReady }),
}));

const graph = {
  version: 1,
  description: 'Order',
  meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: '', editHistory: [] },
  process: { id: 'P', name: 'Order', kind: 'process' },
  elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }],
  flows: [],
} as RichGraph;

beforeEach(() => {
  canvasReady = true;
  changeTarget.mockReset().mockResolvedValue({ ok: true });
  useAppStore.setState({ locale: 'en', richGraph: graph, assistantBusy: false });
});
afterEach(() => {
  cleanup();
  useAppStore.setState({ locale: 'en', richGraph: null, assistantBusy: false });
});

const c7 = () => screen.getByRole('button', { name: 'Camunda 7' });
const c8 = () => screen.getByRole('button', { name: 'Camunda 8' });

describe('EngineHint', () => {
  it('shows the hint and both engines while the diagram has no engine', () => {
    render(<EngineHint />);
    expect(screen.getByTestId('engine-hint')).toBeTruthy();
    expect(c7()).toBeTruthy();
    expect(c8()).toBeTruthy();
  });

  it('switches the engine on click', () => {
    render(<EngineHint />);
    fireEvent.click(c8());
    expect(changeTarget).toHaveBeenCalledWith('c8');
    fireEvent.click(c7());
    expect(changeTarget).toHaveBeenCalledWith('c7');
  });

  it('renders nothing without a diagram or once an engine is set', () => {
    useAppStore.setState({ richGraph: null });
    const { container, rerender } = render(<EngineHint />);
    expect(container.firstChild).toBeNull();
    act(() => useAppStore.setState({ richGraph: { ...graph, target: 'c8' } }));
    rerender(<EngineHint />);
    expect(container.firstChild).toBeNull();
  });

  it('disables the buttons while the assistant works or the canvas is not ready', () => {
    useAppStore.setState({ assistantBusy: true });
    const { rerender } = render(<EngineHint />);
    expect((c7() as HTMLButtonElement).disabled).toBe(true);
    expect((c8() as HTMLButtonElement).disabled).toBe(true);
    act(() => useAppStore.setState({ assistantBusy: false }));
    canvasReady = false;
    rerender(<EngineHint />);
    expect((c8() as HTMLButtonElement).disabled).toBe(true);
  });

  it('says why when the change is refused', async () => {
    changeTarget.mockResolvedValue({ ok: false, reason: 'failed' });
    render(<EngineHint />);
    fireEvent.click(c7());
    expect((await screen.findByTestId('engine-hint-blocked')).textContent).toBe('The engine could not be changed. Try again.');
  });
});
