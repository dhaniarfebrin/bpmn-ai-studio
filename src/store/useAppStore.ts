import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ProviderId } from '@/lib/providers';
import type { ModelOption } from '@/lib/providerModels';
import type { RichGraph } from '@/lib/richGraphSchema';
import type { UsageTotals } from '@/lib/usage';
import { detectLocale, setCurrentLocale, t, type Locale } from '../i18n';
import {
  loadRichGraph,
  saveRichGraph,
  clearRichGraph as clearStoredRichGraph,
  capEditHistory,
} from '../lib/richGraphStorage';

function computeConfigured(provider: ProviderId, apiKey: string, routerBaseUrl: string): boolean {
  if (provider === 'router') return !!(apiKey && routerBaseUrl);
  return !!apiKey;
}

function normalizeRichGraph(g: RichGraph): RichGraph {
  return {
    ...g,
    meta: { ...g.meta, editHistory: capEditHistory(g.meta.editHistory) },
  };
}

interface AppState {
  provider: ProviderId;
  apiKey: string;
  isConfigured: boolean;
  hasAcknowledgedPrivacy: boolean;
  acknowledgePrivacy: () => void;
  locale: Locale;
  setLocale: (locale: Locale) => void;
  propertiesPanelCollapsed: boolean;
  availableModels: ModelOption[];
  routerBaseUrl: string;
  routerModels: ModelOption[];
  richGraph: RichGraph | null;
  bpmnImportWarnings: string[];
  lastUsage: UsageTotals | null;
  sessionTokens: number;
  sessionInput: number;
  sessionOutput: number;
  assistantBusy: boolean;
  setAssistantBusy: (busy: boolean) => void;
  recordUsage: (usage: UsageTotals) => void;
  setProvider: (provider: ProviderId) => void;
  setApiKey: (key: string) => void;
  setAvailableModels: (models: ModelOption[]) => void;
  setRouterBaseUrl: (url: string) => void;
  setRouterModels: (models: ModelOption[]) => void;
  togglePropertiesPanel: () => void;
  setRichGraph: (g: RichGraph) => void;
  clearRichGraph: () => void;
  setBpmnImportWarnings: (warnings: string[]) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      provider: 'deepseek',
      apiKey: '',
      isConfigured: false,
      hasAcknowledgedPrivacy: false,
      acknowledgePrivacy: () => set({ hasAcknowledgedPrivacy: true }),
      locale: detectLocale(),
      setLocale: (locale: Locale) => set({ locale }),
      propertiesPanelCollapsed: true,
      availableModels: [],
      routerBaseUrl: '',
      routerModels: [],
      setProvider: (provider: ProviderId) =>
        set((state) => ({
          provider,
          isConfigured: computeConfigured(provider, state.apiKey, state.routerBaseUrl),
        })),
      setApiKey: (key: string) =>
        set((state) => ({
          apiKey: key,
          isConfigured: computeConfigured(state.provider, key, state.routerBaseUrl),
        })),
      setAvailableModels: (models: ModelOption[]) => set({ availableModels: models }),
      setRouterBaseUrl: (url: string) =>
        set((state) => ({
          routerBaseUrl: url,
          isConfigured: computeConfigured(state.provider, state.apiKey, url),
        })),
      setRouterModels: (models: ModelOption[]) => set({ routerModels: models }),
      richGraph: loadRichGraph(),
      bpmnImportWarnings: [],
      lastUsage: null,
      sessionTokens: 0,
      sessionInput: 0,
      sessionOutput: 0,
      assistantBusy: false,
      setAssistantBusy: (busy: boolean) => set({ assistantBusy: busy }),
      recordUsage: (usage: UsageTotals) =>
        set((state) => ({
          lastUsage: usage,
          sessionTokens: state.sessionTokens + usage.total,
          sessionInput: state.sessionInput + usage.input,
          sessionOutput: state.sessionOutput + usage.output,
        })),
      setBpmnImportWarnings: (warnings: string[]) => set({ bpmnImportWarnings: warnings }),
      setRichGraph: (g: RichGraph) => {
        const normalized = normalizeRichGraph(g);
        const saved = saveRichGraph(normalized);
        set((state) => ({
          richGraph: normalized,
          ...(saved
            ? {}
            : {
                bpmnImportWarnings: [
                  ...state.bpmnImportWarnings,
                  t('errors.storageFull'),
                ],
              }),
        }));
      },
      clearRichGraph: () => {
        clearStoredRichGraph();
        set({ richGraph: null });
      },
      togglePropertiesPanel: () =>
        set((state) => ({
          propertiesPanelCollapsed: !state.propertiesPanelCollapsed,
        })),
    }),
    {
      name: 'bpmn-ai-storage',
      partialize: (state) => {
        const {
          richGraph: _r,
          setRichGraph: _s,
          clearRichGraph: _c,
          bpmnImportWarnings: _w,
          setBpmnImportWarnings: _sw,
          lastUsage: _u,
          sessionTokens: _t,
          sessionInput: _si,
          sessionOutput: _so,
          recordUsage: _ru,
          assistantBusy: _ab,
          setAssistantBusy: _sab,
          ...rest
        } = state;
        void _r; void _s; void _c; void _w; void _sw; void _u; void _t; void _si; void _so; void _ru; void _ab; void _sab;
        return rest;
      },
    }
  )
);

// One-way link to i18n: the translator follows the persisted locale.
setCurrentLocale(useAppStore.getState().locale);
useAppStore.subscribe((state) => setCurrentLocale(state.locale));
