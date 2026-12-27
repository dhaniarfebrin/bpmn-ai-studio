import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/features/bpmn/BpmnModelerContext', () => ({
  useBpmnModeler: () => ({ getModeler: () => null, setBpmnImporter: () => {}, setLayoutTidier: () => {}, setTargetChanger: () => {}, setPlaceholderSyncer: () => {}, setResetSaver: () => {}, setGraphPatcher: () => {} }),
}));

import { useChatLogic } from './useChatLogic';
import { useAppStore } from '@/store/useAppStore';

const models = [
  { id: 'gpt-6-sol', label: 'Sol' },
  { id: 'gpt-6-luna', label: 'Luna' },
];
const initial = useAppStore.getInitialState();

/** What a page load does: a fresh store that reads the saved settings, and a fresh hook. */
async function reload() {
  cleanup();
  const saved = localStorage.getItem('bpmn-ai-storage')!;
  useAppStore.setState(initial, true);
  localStorage.setItem('bpmn-ai-storage', saved);
  await useAppStore.persist.rehydrate();
  return renderHook(() => useChatLogic());
}

beforeEach(() => {
  localStorage.clear();
  useAppStore.setState({ ...initial, provider: 'openai', apiKey: 'sk-test', isConfigured: true, availableModels: models }, true);
});

afterEach(cleanup);

describe('the picked model', () => {
  it('is still picked after a reload', async () => {
    const first = renderHook(() => useChatLogic());
    act(() => first.result.current.actions.setSelectedModel('gpt-6-luna'));
    const second = await reload();
    expect(second.result.current.state.selectedModel).toBe('gpt-6-luna');
    expect(useAppStore.getState().composerModel).toBe('gpt-6-luna');
  });

  it('comes back when a reload happened while its model was not in the list', async () => {
    const first = renderHook(() => useChatLogic());
    act(() => first.result.current.actions.setSelectedModel('gpt-6-luna'));
    act(() => useAppStore.getState().setAvailableModels([models[0]]));
    const second = await reload();
    expect(second.result.current.state.selectedModel).toBe('');
    act(() => useAppStore.getState().setAvailableModels(models));
    expect(second.result.current.state.selectedModel).toBe('gpt-6-luna');
  });
});
