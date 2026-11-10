import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BpmnModelerProvider } from '@/features/bpmn/BpmnModelerContext';
import { getTemplate } from '@/features/chat/templates';
import { useAppStore } from '@/store/useAppStore';
import { specFromAi } from '@/lib/forms/formSpec';
import { resetPageState } from '@/lib/workspace';

vi.mock('./useCanvasSelection', () => ({
  useCanvasSelection: vi.fn(() => null),
  useSelectTask: () => vi.fn(),
}));
vi.mock('./FormWorkspace', () => ({ default: () => <div data-testid="form-workspace" /> }));
import { FormsHost } from './FormsHost';
import { useFormsStore } from './formsStore';

const graph = getTemplate('leave-request', 'en');

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  useAppStore.setState({ locale: 'en', richGraph: graph, isConfigured: true });
  useFormsStore.setState({ workspaceOpen: false, offer: true, forms: {} });
});
afterEach(cleanup);

const mount = () =>
  render(
    <BpmnModelerProvider>
      <FormsHost />
    </BpmnModelerProvider>
  );

describe('the offer to create forms', () => {
  it('shows after the first diagram', () => {
    mount();
    expect(screen.getByTestId('forms-offer')).toBeTruthy();
  });

  it('is hidden while the form workspace is open and comes back when it closes', async () => {
    mount();
    await act(async () => useFormsStore.setState({ workspaceOpen: true }));
    expect(screen.queryByTestId('forms-offer')).toBeNull();
    await act(async () => useFormsStore.setState({ workspaceOpen: false }));
    expect(screen.getByTestId('forms-offer')).toBeTruthy();
  });

  it('waits while an interview asks its questions and shows when it ends', async () => {
    mount();
    await act(async () => useFormsStore.setState({ offerHeld: true }));
    expect(screen.queryByTestId('forms-offer')).toBeNull();
    await act(async () => useFormsStore.setState({ offerHeld: false }));
    expect(screen.getByTestId('forms-offer')).toBeTruthy();
  });

  it('is dropped once a form exists', async () => {
    mount();
    const spec = specFromAi(
      { taskId: 't_form', fields: [{ key: 'fullName', kind: 'text', label: 'Full name' }] },
      { newId: () => 'id_1' }
    );
    await act(async () => useFormsStore.setState({ forms: { t_form: spec } }));
    expect(screen.queryByTestId('forms-offer')).toBeNull();
    expect(useFormsStore.getState().offer).toBe(false);
  });
});
