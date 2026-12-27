import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  sessionStorage.clear();
  useAppStore.setState({
    provider: 'openai',
    apiKey: '',
    rememberKey: true,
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
    expect(localStorage.getItem('bpmn-studio.richGraph.v2')).toContain('"id":"S"');
    useAppStore.getState().clearRichGraph();
    expect(useAppStore.getState().richGraph).toBeNull();
    expect(localStorage.getItem('bpmn-studio.richGraph.v2')).toBeNull();
  });

  it('dropRichGraph forgets the graph but keeps resetEpoch, unlike clearRichGraph', () => {
    useAppStore.getState().setRichGraph(graph());
    const epoch = useAppStore.getState().resetEpoch;
    useAppStore.getState().dropRichGraph();
    expect(useAppStore.getState().richGraph).toBeNull();
    expect(localStorage.getItem('bpmn-studio.richGraph.v2')).toBeNull();
    expect(useAppStore.getState().resetEpoch).toBe(epoch);
    useAppStore.getState().clearRichGraph();
    expect(useAppStore.getState().resetEpoch).toBe(epoch + 1);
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

describe('the engine of decisions without a process', () => {
  const XML = '<definitions id="d"><decision id="risk" name="Risk"/></definitions>';

  it('starts as the engine stored with the decisions when the diagram has no graph', async () => {
    const { saveDmn } = await import('@/lib/dmn/dmnStorage');
    saveDmn(XML, 'c8');
    vi.resetModules();
    const { useAppStore: fresh } = await import('./useAppStore');
    expect(fresh.getState().richGraph).toBeNull();
    expect(fresh.getState().pendingTarget).toBe('c8');
  });

  it('starts plain without decisions, and when the diagram has a graph (its own target decides)', async () => {
    vi.resetModules();
    expect((await import('./useAppStore')).useAppStore.getState().pendingTarget).toBe('none');
    const { saveDmn } = await import('@/lib/dmn/dmnStorage');
    saveDmn(XML, 'c8');
    useAppStore.getState().setRichGraph(graph());
    vi.resetModules();
    const { useAppStore: fresh } = await import('./useAppStore');
    expect(fresh.getState().richGraph).not.toBeNull();
    expect(fresh.getState().pendingTarget).toBe('none');
  });

  it('keeps the engine of the decisions through a reset, which keeps them', async () => {
    const { saveDmn } = await import('@/lib/dmn/dmnStorage');
    saveDmn(XML, 'c7');
    useAppStore.getState().setRichGraph(graph());
    useAppStore.getState().clearRichGraph();
    expect(useAppStore.getState().pendingTarget).toBe('c7');
  });
});

const SESSION_KEY = 'bpmn-ai-session-key';
const blob = () => localStorage.getItem('bpmn-ai-storage') ?? '';

describe('rememberKey', () => {
  it('defaults to true and keeps the key in localStorage only', () => {
    expect(useAppStore.getInitialState().rememberKey).toBe(true);
    useAppStore.getState().setApiKey('sk-secret');
    expect(JSON.parse(blob()).state.apiKey).toBe('sk-secret');
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it('keeps the key out of localStorage and in sessionStorage when off', () => {
    useAppStore.getState().setRememberKey(false);
    useAppStore.getState().setApiKey('sk-secret');
    expect(blob()).not.toContain('sk-secret');
    expect(JSON.parse(blob()).state.rememberKey).toBe(false);
    expect(sessionStorage.getItem(SESSION_KEY)).toBe('sk-secret');
    expect(useAppStore.getState().isConfigured).toBe(true);
  });

  it('moves the key between storages when toggled', () => {
    useAppStore.getState().setApiKey('sk-secret');
    useAppStore.getState().setRememberKey(false);
    expect(blob()).not.toContain('sk-secret');
    expect(sessionStorage.getItem(SESSION_KEY)).toBe('sk-secret');
    useAppStore.getState().setRememberKey(true);
    expect(JSON.parse(blob()).state.apiKey).toBe('sk-secret');
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it('clearing the key empties both storages', () => {
    useAppStore.getState().setApiKey('sk-secret');
    useAppStore.getState().setRememberKey(false);
    useAppStore.getState().setApiKey('');
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
    useAppStore.getState().setRememberKey(true);
    expect(JSON.parse(blob()).state.apiKey).toBe('');
  });

  it('rehydrates a session-only key and stays configured after reload', async () => {
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({
        state: { provider: 'openai', apiKey: '', rememberKey: false, isConfigured: true },
        version: 0,
      }),
    );
    sessionStorage.setItem(SESSION_KEY, 'sk-secret');
    vi.resetModules();
    const { useAppStore: fresh } = await import('./useAppStore');
    expect(fresh.getState().rememberKey).toBe(false);
    expect(fresh.getState().apiKey).toBe('sk-secret');
    expect(fresh.getState().isConfigured).toBe(true);
  });

  it('is not configured after the tab closed (session key gone)', async () => {
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({
        state: { provider: 'openai', apiKey: '', rememberKey: false, isConfigured: true },
        version: 0,
      }),
    );
    vi.resetModules();
    const { useAppStore: fresh } = await import('./useAppStore');
    expect(fresh.getState().apiKey).toBe('');
    expect(fresh.getState().isConfigured).toBe(false);
  });

  it('treats a blob from before the option existed as remembered', async () => {
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({ state: { provider: 'openai', apiKey: 'sk-old', isConfigured: true }, version: 0 }),
    );
    vi.resetModules();
    const { useAppStore: fresh } = await import('./useAppStore');
    expect(fresh.getState().rememberKey).toBe(true);
    expect(fresh.getState().apiKey).toBe('sk-old');
    expect(fresh.getState().isConfigured).toBe(true);
  });

  it('survives storage that throws (private mode)', async () => {
    // Only this store's keys throw; the RichGraph storage guards itself separately.
    const proto = Storage.prototype;
    const { setItem, getItem, removeItem } = proto;
    const mine = (k: string) => k === 'bpmn-ai-storage' || k === SESSION_KEY;
    const spies = [
      vi.spyOn(proto, 'setItem').mockImplementation(function (this: Storage, k, v) {
        if (mine(k)) throw new Error('denied');
        setItem.call(this, k, v);
      }),
      vi.spyOn(proto, 'getItem').mockImplementation(function (this: Storage, k) {
        if (mine(k)) throw new Error('denied');
        return getItem.call(this, k);
      }),
      vi.spyOn(proto, 'removeItem').mockImplementation(function (this: Storage, k) {
        if (mine(k)) throw new Error('denied');
        removeItem.call(this, k);
      }),
    ];
    try {
      useAppStore.getState().setRememberKey(false);
      expect(() => useAppStore.getState().setApiKey('sk-secret')).not.toThrow();
      expect(useAppStore.getState().apiKey).toBe('sk-secret');
      vi.resetModules();
      const { useAppStore: fresh } = await import('./useAppStore');
      expect(fresh.getState().apiKey).toBe('');
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
  });
});

describe('retired model ids', () => {
  async function rehydrate(state: Record<string, unknown>) {
    localStorage.setItem('bpmn-ai-storage', JSON.stringify({ state, version: 0 }));
    vi.resetModules();
    const { useAppStore: fresh } = await import('./useAppStore');
    return fresh.getState();
  }

  it('moves a saved deepseek-chat / deepseek-reasoner list onto the current models', async () => {
    const s = await rehydrate({
      provider: 'deepseek',
      availableModels: [
        { id: 'deepseek-chat', label: 'DeepSeek-V3 Chat' },
        { id: 'deepseek-reasoner', label: 'DeepSeek-Reasoner' },
      ],
    });
    expect(s.availableModels.map((m) => m.id)).toEqual(['deepseek-flash', 'deepseek-v4-pro']);
    expect(s.availableModels[0]?.label).toBe('DeepSeek Flash');
  });

  it('does not list a model twice when the new id is already saved', async () => {
    const s = await rehydrate({
      provider: 'deepseek',
      availableModels: [
        { id: 'deepseek-chat', label: 'old' },
        { id: 'deepseek-flash', label: 'DeepSeek Flash' },
      ],
    });
    expect(s.availableModels.map((m) => m.id)).toEqual(['deepseek-flash']);
  });

  it('moves a saved Anthropic list off retired ids, including dated ones', async () => {
    const s = await rehydrate({
      provider: 'anthropic',
      availableModels: [
        { id: 'claude-sonnet-4-5-20250929', label: 'Claude Sonnet 4.5' },
        { id: 'claude-opus-4-1-20250805', label: 'Claude Opus 4.1' },
        { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
      ],
    });
    expect(s.availableModels.map((m) => m.id)).toEqual(['claude-sonnet-5-5', 'claude-opus-4-8']);
  });

  it('leaves other providers and router models alone', async () => {
    const legacy = [{ id: 'deepseek-chat', label: 'mine' }];
    const s = await rehydrate({ provider: 'router', availableModels: legacy, routerModels: legacy });
    expect(s.availableModels).toEqual(legacy);
    expect(s.routerModels).toEqual(legacy);
    const o = await rehydrate({ provider: 'openai', availableModels: [{ id: 'gpt-6-luna', label: 'mine' }] });
    expect(o.availableModels).toEqual([{ id: 'gpt-6-luna', label: 'mine', vision: true }]);
  });

  it('drops saved non-chat ids an older filter let through', async () => {
    const s = await rehydrate({
      provider: 'openai',
      availableModels: [
        { id: 'gpt-transcribe', label: 'gpt-transcribe' },
        { id: 'gpt-realtime-mini', label: 'gpt-realtime-mini' },
        { id: 'gpt-6-luna', label: 'gpt-6-luna' },
      ],
    });
    expect(s.availableModels.map((m) => m.id)).toEqual(['gpt-6-luna']);
    const g = await rehydrate({
      provider: 'gemini',
      availableModels: [
        { id: 'gemini-3.5-flash-lite-preview-tts', label: 'tts' },
        { id: 'gemini-3.5-flash-lite', label: 'flash lite' },
      ],
    });
    expect(g.availableModels.map((m) => m.id)).toEqual(['gemini-3.5-flash-lite']);
  });
});

describe('rememberKey across tabs', () => {
  it('follows another tab turning remember off and never writes the key back', async () => {
    useAppStore.getState().setApiKey('sk-secret');
    // Another tab turned the option off: its blob has no key.
    const blob = JSON.stringify({
      state: { ...JSON.parse(localStorage.getItem('bpmn-ai-storage')!).state, apiKey: '', rememberKey: false },
      version: 0,
    });
    localStorage.setItem('bpmn-ai-storage', blob);
    window.dispatchEvent(new StorageEvent('storage', { key: 'bpmn-ai-storage', newValue: blob }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(useAppStore.getState().rememberKey).toBe(false);
    useAppStore.getState().togglePropertiesPanel();
    expect(localStorage.getItem('bpmn-ai-storage')).not.toContain('sk-secret');
  });

  it('stays configured after reload when another tab saved isConfigured false', async () => {
    localStorage.setItem(
      'bpmn-ai-storage',
      JSON.stringify({
        state: { provider: 'openai', apiKey: '', rememberKey: false, isConfigured: false },
        version: 0,
      }),
    );
    sessionStorage.setItem(SESSION_KEY, 'sk-secret');
    vi.resetModules();
    const { useAppStore: fresh } = await import('./useAppStore');
    expect(fresh.getState().apiKey).toBe('sk-secret');
    expect(fresh.getState().isConfigured).toBe(true);
  });
});

describe('form editor state', () => {
  beforeEach(() => useAppStore.setState({ activeFormTaskId: null, selectedFieldId: null }));

  it('starts with no form open and no field selected', () => {
    expect(useAppStore.getState().activeFormTaskId).toBeNull();
    expect(useAppStore.getState().selectedFieldId).toBeNull();
  });

  it('switching the form clears the field selection, re-opening the same form keeps it', () => {
    const { setActiveFormTaskId, setSelectedFieldId } = useAppStore.getState();
    setActiveFormTaskId('T1');
    setSelectedFieldId('f1');
    setActiveFormTaskId('T1');
    expect(useAppStore.getState().selectedFieldId).toBe('f1');
    setActiveFormTaskId('T2');
    expect(useAppStore.getState().activeFormTaskId).toBe('T2');
    expect(useAppStore.getState().selectedFieldId).toBeNull();
  });

  it('is reset when the diagram is cleared', () => {
    useAppStore.setState({ richGraph: graph(), activeFormTaskId: 'T1', selectedFieldId: 'f1' });
    useAppStore.getState().clearRichGraph();
    expect(useAppStore.getState().activeFormTaskId).toBeNull();
    expect(useAppStore.getState().selectedFieldId).toBeNull();
  });

  it('is never persisted', () => {
    useAppStore.getState().setActiveFormTaskId('T1');
    useAppStore.getState().setSelectedFieldId('f1');
    useAppStore.getState().setApiKey('k');
    const stored = JSON.parse(localStorage.getItem('bpmn-ai-storage') || '{}');
    expect(stored.state).not.toHaveProperty('activeFormTaskId');
    expect(stored.state).not.toHaveProperty('selectedFieldId');
    expect(stored.state).not.toHaveProperty('setActiveFormTaskId');
  });
});

describe('composer model', () => {
  it('holds the model the composer shows, for features that call the model, and is never persisted', () => {
    expect(useAppStore.getState().composerModel).toBe('');
    useAppStore.getState().setComposerModel('gpt-x');
    expect(useAppStore.getState().composerModel).toBe('gpt-x');
    useAppStore.getState().setApiKey('k');
    const stored = JSON.parse(localStorage.getItem('bpmn-ai-storage') || '{}');
    expect(stored.state).not.toHaveProperty('composerModel');
    expect(stored.state).not.toHaveProperty('setComposerModel');
    useAppStore.getState().setComposerModel('');
  });
});

describe('Studio AI (cloud on, no key)', () => {
  const cloudEnv = () => {
    vi.stubEnv('VITE_API_URL', 'https://api.test');
    vi.stubEnv('VITE_FIREBASE_API_KEY', 'k');
    vi.stubEnv('VITE_FIREBASE_AUTH_DOMAIN', 'd.test');
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'p');
  };
  const cloudOffEnv = () => {
    vi.stubEnv('VITE_API_URL', '');
    vi.stubEnv('VITE_FIREBASE_API_KEY', '');
  };
  async function fresh(state?: Record<string, unknown>) {
    localStorage.clear();
    sessionStorage.clear();
    if (state) localStorage.setItem('bpmn-ai-storage', JSON.stringify({ state, version: 0 }));
    vi.resetModules();
    return (await import('./useAppStore')).useAppStore;
  }
  afterEach(() => vi.unstubAllEnvs());

  it('is the default and counts as configured with no key', async () => {
    cloudEnv();
    const store = await fresh();
    expect(store.getState()).toMatchObject({ provider: 'studio', isConfigured: true, apiKey: '' });
  });

  it('stays configured after a reload (the persisted merge does not unset it)', async () => {
    cloudEnv();
    const store = await fresh({ provider: 'studio', apiKey: '', isConfigured: true });
    expect(store.getState()).toMatchObject({ provider: 'studio', isConfigured: true });
  });

  it('takes over from a provider whose key is gone, but not from one that has a key', async () => {
    cloudEnv();
    expect((await fresh({ provider: 'deepseek', apiKey: '', rememberKey: true })).getState()).toMatchObject({
      provider: 'studio',
      isConfigured: true,
    });
    const own = await fresh({ provider: 'deepseek', apiKey: 'sk-own', rememberKey: true, isConfigured: true });
    expect(own.getState()).toMatchObject({ provider: 'deepseek', isConfigured: true });
  });

  it('removing the own key falls back to Studio; a saved key switches away from it', async () => {
    cloudEnv();
    const store = await fresh({ provider: 'deepseek', apiKey: 'sk-own', rememberKey: true, isConfigured: true });
    store.getState().setApiKey('');
    expect(store.getState()).toMatchObject({ provider: 'studio', isConfigured: true });
    store.getState().setProvider('openai');
    expect(store.getState().isConfigured).toBe(false);
    store.getState().setApiKey('sk-new');
    expect(store.getState()).toMatchObject({ provider: 'openai', isConfigured: true });
  });

  it('is not available with the cloud off: a saved studio provider moves to deepseek', async () => {
    cloudOffEnv();
    const store = await fresh({ provider: 'studio', apiKey: '', isConfigured: true });
    expect(store.getState()).toMatchObject({ provider: 'deepseek', isConfigured: false });
    const plain = await fresh();
    expect(plain.getState()).toMatchObject({ provider: 'deepseek', isConfigured: false });
  });
});

describe('assistant width', () => {
  async function rehydrate(assistantWidth: unknown) {
    localStorage.setItem('bpmn-ai-storage', JSON.stringify({ state: { assistantWidth, assistantReading: true }, version: 0 }));
    vi.resetModules();
    const { useAppStore: fresh } = await import('./useAppStore');
    return fresh.getState();
  }

  it('keeps a saved width and reading mode, and drops a width that is not a number', async () => {
    expect(await rehydrate(420)).toMatchObject({ assistantWidth: 420, assistantReading: true });
    for (const bad of ['420', {}, null]) expect((await rehydrate(bad)).assistantWidth).toBeNull();
  });
});
