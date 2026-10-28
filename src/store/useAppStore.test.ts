import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RichGraph } from '@/lib/richGraphSchema';
import { useAppStore } from './useAppStore';

const now = '2026-01-01T00:00:00.000Z';

function graph(): RichGraph {
  return {
    version: 1,
    description: 'Test',
    meta: { createdAt: now, updatedAt: now, originalPrompt: 'test', editHistory: [] },
    process: { id: 'P', name: 'P', kind: 'process' },
    elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }],
    flows: [],
  };
}

beforeEach(() => {
  localStorage.clear();
  useAppStore.setState({
    provider: 'openai',
    apiKey: '',
    isConfigured: false,
    hasAcknowledgedPrivacy: false,
    propertiesPanelCollapsed: false,
    availableModels: [],
    routerBaseUrl: '',
    routerModels: [],
    richGraph: null,
    bpmnImportWarnings: [],
  });
});

describe('useAppStore', () => {
  it('recomputes configuration when provider, key or router URL change', () => {
    useAppStore.getState().setProvider('router');
    expect(useAppStore.getState().isConfigured).toBe(false);
    useAppStore.getState().setApiKey('key');
    expect(useAppStore.getState().isConfigured).toBe(false);
    useAppStore.getState().setRouterBaseUrl('https://router.test/v1');
    expect(useAppStore.getState().isConfigured).toBe(true);
    useAppStore.getState().setProvider('openai');
    expect(useAppStore.getState().isConfigured).toBe(true);
    useAppStore.getState().setApiKey('');
    expect(useAppStore.getState().isConfigured).toBe(false);
  });

  it('has beginner defaults', () => {
    useAppStore.setState(useAppStore.getInitialState());
    expect(useAppStore.getState().provider).toBe('deepseek');
    expect(useAppStore.getState().propertiesPanelCollapsed).toBe(true);
  });

  it('persists privacy acknowledgment', () => {
    expect(useAppStore.getState().hasAcknowledgedPrivacy).toBe(false);
    useAppStore.getState().acknowledgePrivacy();
    expect(useAppStore.getState().hasAcknowledgedPrivacy).toBe(true);
    const stored = JSON.parse(localStorage.getItem('bpmn-ai-storage') || '{}');
    expect(stored.state.hasAcknowledgedPrivacy).toBe(true);
  });

  it('stores models, panel state and import warnings', () => {
    useAppStore.getState().setAvailableModels([{ id: 'm', label: 'Model' }]);
    useAppStore.getState().setRouterModels([{ id: 'r', label: 'Router' }]);
    useAppStore.getState().togglePropertiesPanel();
    useAppStore.getState().setBpmnImportWarnings(['warning']);
    expect(useAppStore.getState().availableModels).toHaveLength(1);
    expect(useAppStore.getState().routerModels).toHaveLength(1);
    expect(useAppStore.getState().propertiesPanelCollapsed).toBe(true);
    expect(useAppStore.getState().bpmnImportWarnings).toEqual(['warning']);
  });

  it('persists and clears the RichGraph', () => {
    useAppStore.getState().setRichGraph(graph());
    expect(useAppStore.getState().richGraph?.elements[0]?.id).toBe('S');
    expect(localStorage.getItem('bpmn-studio.richGraph.v1')).toContain('"id":"S"');
    useAppStore.getState().clearRichGraph();
    expect(useAppStore.getState().richGraph).toBeNull();
    expect(localStorage.getItem('bpmn-studio.richGraph.v1')).toBeNull();
  });

  it('keeps the assistant-busy flag out of persisted state', () => {
    useAppStore.getState().setAssistantBusy(true);
    useAppStore.getState().togglePropertiesPanel();
    const stored = JSON.parse(localStorage.getItem('bpmn-ai-storage') || '{}');
    expect(stored.state).toBeDefined();
    expect(stored.state).not.toHaveProperty('assistantBusy');
    expect(stored.state).not.toHaveProperty('setAssistantBusy');
    useAppStore.getState().setAssistantBusy(false);
  });

  it('persists the chosen locale', () => {
    useAppStore.getState().setLocale('id');
    const stored = JSON.parse(localStorage.getItem('bpmn-ai-storage') || '{}');
    expect(stored.state.locale).toBe('id');
    useAppStore.getState().setLocale('en');
  });

  it('falls back to the detected locale when persisted state has none', async () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('id-ID');
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({ state: { provider: 'openai', hasAcknowledgedPrivacy: true }, version: 0 }),
    );
    vi.resetModules();
    const { useAppStore: fresh } = await import('./useAppStore');
    expect(fresh.getState().locale).toBe('id');
    expect(fresh.getState().provider).toBe('openai');
  });

  it('keeps a persisted locale over the detected one', async () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('id-ID');
    localStorage.setItem('bpmn-ai-storage', JSON.stringify({ state: { locale: 'en' }, version: 0 }));
    vi.resetModules();
    const { useAppStore: fresh } = await import('./useAppStore');
    expect(fresh.getState().locale).toBe('en');
  });
});
