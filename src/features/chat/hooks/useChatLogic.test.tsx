import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/features/bpmn/BpmnModelerContext', () => ({
  useBpmnModeler: () => ({
    getModeler: () => null,
    setBpmnImporter: vi.fn(),
    setLayoutTidier: vi.fn(),
    setTargetChanger: vi.fn(),
    setPlaceholderSyncer: vi.fn(),
    setResetSaver: vi.fn(),
    setGraphPatcher: vi.fn(),
  }),
}));

import { useChatLogic } from './useChatLogic';
import { useAppStore } from '@/store/useAppStore';

beforeEach(() => {
  localStorage.clear();
  useAppStore.setState({
    provider: 'openai',
    apiKey: '',
    isConfigured: false,
    propertiesPanelCollapsed: false,
    availableModels: [],
    routerBaseUrl: '',
    routerModels: [],
    richGraph: null,
    bpmnImportWarnings: [],
  });
});

afterEach(cleanup);

describe('useChatLogic', () => {
  it('loads persisted chat and updates the prompt draft', () => {
    localStorage.setItem(
      'bpmn-studio.chat.v1',
      JSON.stringify([{ role: 'user', display: 'hello', payload: 'hello' }]),
    );
    const { result } = renderHook(() => useChatLogic());
    expect(result.current.state.messages).toHaveLength(1);
    act(() => result.current.actions.setInput('draft'));
    expect(result.current.state.input).toBe('draft');
  });

  it('does not submit while unconfigured', async () => {
    const { result } = renderHook(() => useChatLogic());
    act(() => result.current.actions.setInput('hello'));
    await act(async () => {
      await result.current.actions.onSubmit();
    });
    expect(result.current.state.messages).toHaveLength(0);
    expect(result.current.state.isLoading).toBe(false);
  });
});
