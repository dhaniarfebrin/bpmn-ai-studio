import { create } from 'zustand';
import { persist, type PersistStorage } from 'zustand/middleware';
import type { ProviderId } from '@/lib/providers';
import type { ModelOption } from '@/lib/providerModels';
import { normalizeSavedModels } from '@/lib/modelCatalog';
import type { ExecutionTarget } from '@/lib/bpmnModdle';
import type { RichGraph } from '@/lib/richGraphSchema';
import type { PlaceholderItem } from '@/lib/enginePlaceholders';
import type { EngineIssue } from '@/lib/engineLint/engineLint';
import type { UsageTotals } from '@/lib/usage';
import { estimateCost } from '@/lib/modelPricing';
import { getCloudConfig } from '@/lib/cloud/config';
import { getChatgptStatus, isLocalBuild } from '@/lib/chatgpt/status';
import { detectLocale, setCurrentLocale, t, type Locale } from '../i18n';
import { storageMigrationFailures } from '../lib/storageMigrate';
import { loadDmnTarget } from '../lib/dmn/dmnStorage';
import { rekeyForms } from '../lib/forms/formStorage';
import { settleGraph } from '../lib/settleGraph';
import {
  loadRichGraph,
  saveRichGraph,
  clearRichGraph as clearStoredRichGraph,
  isRichGraphWriteBlocked,
  capEditHistory,
} from '../lib/richGraphStorage';

// Studio (the app's own AI) needs no key, only the cloud build: with cloud on the editor is behind the sign-in.
const cloudOn = (): boolean => getCloudConfig() !== null;

function computeConfigured(provider: ProviderId, apiKey: string, routerBaseUrl: string): boolean {
  if (provider === 'studio') return cloudOn();
  if (provider === 'chatgpt') {
    const { signedIn, planEnabled } = getChatgptStatus();
    return isLocalBuild() && signedIn && planEnabled;
  }
  if (provider === 'router') return !!(apiKey && routerBaseUrl);
  return !!apiKey;
}

// With rememberKey off, the key never reaches localStorage: it lives in sessionStorage
// (same tab, gone on close). Derived from state on every write, so toggling needs no extra code.
const SESSION_KEY = 'bpmn-ai-session-key';

function guard<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

function keyAwareStorage<S extends { apiKey: string; rememberKey: boolean }>(): PersistStorage<S> {
  return {
    getItem: (name) => {
      const raw = guard(() => localStorage.getItem(name));
      const value = raw ? guard(() => JSON.parse(raw) as { state: S; version?: number }) : null;
      if (!value) return null;
      if (value.state.rememberKey === false) {
        value.state.apiKey = guard(() => sessionStorage.getItem(SESSION_KEY)) ?? '';
      }
      return value;
    },
    setItem: (name, value) => {
      const remember = value.state.rememberKey !== false;
      const { apiKey } = value.state;
      guard(() => {
        if (!remember && apiKey) sessionStorage.setItem(SESSION_KEY, apiKey);
        else sessionStorage.removeItem(SESSION_KEY);
      });
      const stored = remember ? value : { ...value, state: { ...value.state, apiKey: '' } };
      guard(() => localStorage.setItem(name, JSON.stringify(stored)));
    },
    removeItem: (name) => {
      guard(() => localStorage.removeItem(name));
      guard(() => sessionStorage.removeItem(SESSION_KEY));
    },
  };
}

/**
 * The stored graph as the canvas draws it. A graph saved by an older build may name an element differently
 * from the canvas (an id the normalizer changes), which leaves the Form tab and the chat without their task.
 * An id change is written back with the forms that follow it, so the next boot starts from the same ids;
 * any other repair stays in memory, so opening a diagram never rewrites it.
 */
function loadSettledRichGraph(): RichGraph | null {
  const loaded = loadRichGraph();
  if (!loaded) return null;
  try {
    const settled = settleGraph(loaded);
    if (!settled.renamed) return loaded;
    rekeyForms(settled.taskMoves);
    saveRichGraph(settled.graph);
    return settled.graph;
  } catch {
    return loaded;
  }
}

function normalizeRichGraph(g: RichGraph): RichGraph {
  return {
    ...g,
    meta: { ...g.meta, editHistory: capEditHistory(g.meta.editHistory) },
  };
}

// Read once, when the store is created: the graph of the open diagram, which also decides where `pendingTarget` starts.
const bootGraph = loadSettledRichGraph();

/** Below this viewport width (px) the Assistant sheet and the properties panel are never open together. */
export const ONE_SHEET_BELOW = 1280;
const isOneSheetViewport = () => typeof window !== 'undefined' && window.innerWidth < ONE_SHEET_BELOW;

/**
 * `placeholders` are the steps of the live canvas that hold a placeholder (null: not measured, the stored graph
 * answers). `issues` are the engine checks of the live canvas.
 */
export interface EngineReadiness {
  placeholders: PlaceholderItem[] | null;
  issues: EngineIssue[];
}

export const NO_READINESS: EngineReadiness = { placeholders: null, issues: [] };

interface AppState {
  provider: ProviderId;
  apiKey: string;
  rememberKey: boolean;
  setRememberKey: (remember: boolean) => void;
  isConfigured: boolean;
  hasAcknowledgedPrivacy: boolean;
  acknowledgePrivacy: () => void;
  /** The one-time "You're using your ChatGPT plan" line was dismissed. */
  chatgptNoticeSeen: boolean;
  acknowledgeChatgptNotice: () => void;
  locale: Locale;
  setLocale: (locale: Locale) => void;
  propertiesPanelCollapsed: boolean;
  /** The Assistant sheet is minimized to its rail. Kept per browser, like the properties panel. */
  assistantSheetCollapsed: boolean;
  setAssistantSheetCollapsed: (collapsed: boolean) => void;
  /** Width of the docked Assistant in px, chosen by dragging; null follows the responsive default. */
  assistantWidth: number | null;
  setAssistantWidth: (width: number | null) => void;
  /** The Assistant is widened for reading, over the canvas. */
  assistantReading: boolean;
  setAssistantReading: (reading: boolean) => void;
  availableModels: ModelOption[];
  routerBaseUrl: string;
  routerModels: ModelOption[];
  richGraph: RichGraph | null;
  /** Counts diagram resets, so the chat can tell a reset of an already empty canvas. Not persisted. */
  resetEpoch: number;
  /** Counts graph drops that are not a reset (a restore to an empty canvas); chat history survives them. */
  dropEpoch: number;
  /** The engine picked for a diagram that does not exist yet; the first generated or loaded diagram takes it. */
  pendingTarget: ExecutionTarget;
  setPendingTarget: (target: ExecutionTarget) => void;
  bpmnImportWarnings: string[];
  /** Engine data the app could not keep that the user has not seen yet (see lib/engineLossy). */
  engineLossy: string[];
  /** What the user already dismissed, so the same loss is not announced again after every render. */
  engineLossySeen: string[];
  lastUsage: UsageTotals | null;
  sessionTokens: number;
  sessionInput: number;
  sessionOutput: number;
  /** USD across the session, each call priced with the provider and model it used. Not persisted. */
  sessionCost: number;
  /** True once any call had no verified price, so `sessionCost` leaves it out. */
  sessionUnpriced: boolean;
  /** User Task whose form is open in the form editor, or null. Not persisted: it follows the open diagram. */
  activeFormTaskId: string | null;
  /** Switching the form also clears the field selection, which belongs to the old form. */
  setActiveFormTaskId: (taskId: string | null) => void;
  /** Field selected in the open form (stable field id, never an index), or null. Not persisted. */
  selectedFieldId: string | null;
  setSelectedFieldId: (fieldId: string | null) => void;
  /** The user's own pick ('' = none), kept while the current provider does not offer it. */
  pickedModel: string;
  setPickedModel: (model: string) => void;
  /** The model the composer shows ('' = the provider's default), for the other features that call the model. Not persisted. */
  composerModel: string;
  setComposerModel: (model: string) => void;
  assistantBusy: boolean;
  setAssistantBusy: (busy: boolean) => void;
  /** What the live canvas says about engine readiness (see useEngineReadiness). Not persisted. */
  engineReadiness: EngineReadiness;
  setEngineReadiness: (readiness: EngineReadiness) => void;
  /** `model` is the call's own provider and model, so a later model switch does not reprice it. */
  recordUsage: (usage: UsageTotals, model?: { provider: ProviderId; model: string }) => void;
  setProvider: (provider: ProviderId) => void;
  setApiKey: (key: string) => void;
  setAvailableModels: (models: ModelOption[]) => void;
  setRouterBaseUrl: (url: string) => void;
  setRouterModels: (models: ModelOption[]) => void;
  togglePropertiesPanel: () => void;
  setRichGraph: (g: RichGraph) => void;
  clearRichGraph: () => void;
  /** Forgets the graph without a reset: chat history and the redo slot stay. */
  dropRichGraph: () => void;
  setBpmnImportWarnings: (warnings: string[]) => void;
  addEngineLossy: (items: string[]) => void;
  /** The user saw the current items: they leave the banner and are not announced again. */
  markEngineLossySeen: () => void;
  /** A different diagram is loaded: nothing from the old one applies. */
  resetEngineLossy: () => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      provider: cloudOn() ? 'studio' : 'deepseek',
      apiKey: '',
      rememberKey: true,
      setRememberKey: (remember: boolean) => set({ rememberKey: remember }),
      isConfigured: cloudOn(),
      hasAcknowledgedPrivacy: false,
      acknowledgePrivacy: () => set({ hasAcknowledgedPrivacy: true }),
      chatgptNoticeSeen: false,
      acknowledgeChatgptNotice: () => set({ chatgptNoticeSeen: true }),
      locale: detectLocale(),
      setLocale: (locale: Locale) => set({ locale }),
      propertiesPanelCollapsed: true,
      assistantSheetCollapsed: false,
      setAssistantSheetCollapsed: (collapsed: boolean) =>
        set(() => ({
          assistantSheetCollapsed: collapsed,
          // Below this width the two sheets would leave the canvas too small: one at a time.
          ...(!collapsed && isOneSheetViewport() ? { propertiesPanelCollapsed: true } : {}),
        })),
      assistantWidth: null,
      setAssistantWidth: (width: number | null) => set({ assistantWidth: width }),
      assistantReading: false,
      setAssistantReading: (reading: boolean) => set({ assistantReading: reading }),
      availableModels: [],
      routerBaseUrl: '',
      routerModels: [],
      setProvider: (provider: ProviderId) =>
        set((state) => ({
          provider,
          isConfigured: computeConfigured(provider, state.apiKey, state.routerBaseUrl),
        })),
      setApiKey: (key: string) =>
        set((state) => {
          // Removing the key with the cloud on falls back to Studio instead of leaving the chat dead.
          const provider = !key && cloudOn() && state.provider !== 'chatgpt' ? 'studio' : state.provider;
          return { apiKey: key, provider, isConfigured: computeConfigured(provider, key, state.routerBaseUrl) };
        }),
      setAvailableModels: (models: ModelOption[]) => set({ availableModels: models }),
      setRouterBaseUrl: (url: string) =>
        set((state) => ({
          routerBaseUrl: url,
          isConfigured: computeConfigured(state.provider, state.apiKey, url),
        })),
      setRouterModels: (models: ModelOption[]) => set({ routerModels: models }),
      richGraph: bootGraph,
      resetEpoch: 0,
      dropEpoch: 0,
      // Decisions without a process still have an engine: the choice that is kept for the first diagram.
      pendingTarget: bootGraph ? 'none' : (loadDmnTarget() ?? 'none'),
      setPendingTarget: (target: ExecutionTarget) => set({ pendingTarget: target }),
      bpmnImportWarnings: [],
      engineLossy: [],
      engineLossySeen: [],
      lastUsage: null,
      sessionTokens: 0,
      sessionInput: 0,
      sessionOutput: 0,
      sessionCost: 0,
      sessionUnpriced: false,
      activeFormTaskId: null,
      setActiveFormTaskId: (taskId: string | null) =>
        set((state) =>
          state.activeFormTaskId === taskId ? {} : { activeFormTaskId: taskId, selectedFieldId: null }
        ),
      selectedFieldId: null,
      setSelectedFieldId: (fieldId: string | null) => set({ selectedFieldId: fieldId }),
      pickedModel: '',
      setPickedModel: (model: string) => set({ pickedModel: model }),
      composerModel: '',
      setComposerModel: (model: string) => set((state) => (state.composerModel === model ? {} : { composerModel: model })),
      assistantBusy: false,
      setAssistantBusy: (busy: boolean) => set({ assistantBusy: busy }),
      engineReadiness: NO_READINESS,
      setEngineReadiness: (readiness: EngineReadiness) => set({ engineReadiness: readiness }),
      recordUsage: (usage: UsageTotals, model) =>
        set((state) => {
          const cost = model ? estimateCost(model.provider, model.model, usage) : null;
          return {
            lastUsage: usage,
            sessionTokens: state.sessionTokens + usage.total,
            sessionInput: state.sessionInput + usage.input,
            sessionOutput: state.sessionOutput + usage.output,
            sessionCost: state.sessionCost + (cost ?? 0),
            sessionUnpriced: state.sessionUnpriced || (cost === null && usage.input + usage.output > 0),
          };
        }),
      setBpmnImportWarnings: (warnings: string[]) => set({ bpmnImportWarnings: warnings }),
      addEngineLossy: (items: string[]) =>
        set((state) => {
          const fresh = [...new Set(items)].filter(
            (item) => !state.engineLossy.includes(item) && !state.engineLossySeen.includes(item),
          );
          return fresh.length > 0 ? { engineLossy: [...state.engineLossy, ...fresh] } : {};
        }),
      markEngineLossySeen: () =>
        set((state) =>
          state.engineLossy.length > 0
            ? { engineLossy: [], engineLossySeen: [...state.engineLossySeen, ...state.engineLossy] }
            : {},
        ),
      resetEngineLossy: () => set({ engineLossy: [], engineLossySeen: [] }),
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
                  t(isRichGraphWriteBlocked() ? 'storage.newerVersion' : 'errors.storageFull'),
                ],
              }),
        }));
      },
      clearRichGraph: () => {
        clearStoredRichGraph();
        set((state) => ({
          richGraph: null,
          resetEpoch: state.resetEpoch + 1,
          // The decisions of the diagram stay through a reset, and so does their engine.
          pendingTarget: loadDmnTarget() ?? 'none',
          activeFormTaskId: null,
          selectedFieldId: null,
        }));
      },
      dropRichGraph: () => {
        clearStoredRichGraph();
        set((state) => ({
          richGraph: null,
          dropEpoch: state.dropEpoch + 1,
          pendingTarget: loadDmnTarget() ?? 'none',
          activeFormTaskId: null,
          selectedFieldId: null,
        }));
      },
      togglePropertiesPanel: () =>
        set((state) => ({
          propertiesPanelCollapsed: !state.propertiesPanelCollapsed,
          ...(state.propertiesPanelCollapsed && isOneSheetViewport() ? { assistantSheetCollapsed: true } : {}),
        })),
    }),
    {
      name: 'bpmn-ai-storage',
      storage: keyAwareStorage(),
      // A session-only key may be gone after a restart, so it cannot stay "configured".
      merge: (persisted, current) => {
        const merged = { ...current, ...(persisted as Partial<AppState>) };
        if (!Number.isFinite(merged.assistantWidth)) merged.assistantWidth = null;
        // Studio only exists in a cloud build; with the cloud on and no key it is the default AI.
        if (merged.provider === 'studio' && !cloudOn()) merged.provider = 'deepseek';
        else if (merged.provider === 'chatgpt' && !isLocalBuild()) {
          merged.provider = cloudOn() && !merged.apiKey ? 'studio' : 'deepseek';
          merged.availableModels = [];
        } else if (cloudOn() && !merged.apiKey && merged.provider !== 'chatgpt') merged.provider = 'studio';
        // The sign-in's own model list is fresher than the saved one.
        if (merged.provider === 'chatgpt' && getChatgptStatus().models.length > 0) {
          merged.availableModels = getChatgptStatus().models;
        }
        // A saved list must not keep offering retired ids or non-chat models saved by an older filter.
        merged.availableModels = normalizeSavedModels(merged.provider, merged.availableModels);
        // Another tab may have saved false while this tab still holds a session key.
        const isConfigured =
          merged.provider === 'studio' || merged.provider === 'chatgpt'
            ? computeConfigured(merged.provider, merged.apiKey, merged.routerBaseUrl)
            : !!merged.apiKey &&
              (merged.isConfigured || computeConfigured(merged.provider, merged.apiKey, merged.routerBaseUrl));
        return { ...merged, isConfigured };
      },
      partialize: (state) => {
        const {
          richGraph: _r,
          resetEpoch: _re,
          dropEpoch: _de,
          pendingTarget: _pt,
          setPendingTarget: _spt,
          setRichGraph: _s,
          clearRichGraph: _c,
          dropRichGraph: _dr,
          bpmnImportWarnings: _w,
          setBpmnImportWarnings: _sw,
          engineLossy: _el,
          engineLossySeen: _els,
          addEngineLossy: _ael,
          markEngineLossySeen: _mels,
          resetEngineLossy: _rel,
          lastUsage: _u,
          sessionTokens: _t,
          sessionInput: _si,
          sessionOutput: _so,
          sessionCost: _sc,
          sessionUnpriced: _sup,
          recordUsage: _ru,
          assistantBusy: _ab,
          setAssistantBusy: _sab,
          engineReadiness: _er,
          setEngineReadiness: _ser,
          composerModel: _cm,
          setComposerModel: _scm,
          activeFormTaskId: _aft,
          setActiveFormTaskId: _saft,
          selectedFieldId: _sf,
          setSelectedFieldId: _ssf,
          ...rest
        } = state;
        void _r; void _re; void _de; void _dr; void _pt; void _spt; void _s; void _c; void _w; void _sw; void _el; void _els; void _ael; void _mels; void _rel; void _u; void _t; void _si; void _so; void _sc; void _sup; void _ru; void _ab; void _sab; void _er; void _ser; void _cm; void _scm; void _aft; void _saft; void _sf; void _ssf;
        return rest;
      },
    }
  )
);

// Settings changed in another tab (e.g. "Remember key" turned off) are adopted here, so this tab's
// next write cannot put the key back into localStorage.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === 'bpmn-ai-storage') void useAppStore.persist.rehydrate();
  });
}

// One-way link to i18n: the translator follows the persisted locale.
setCurrentLocale(useAppStore.getState().locale);
useAppStore.subscribe((state) => setCurrentLocale(state.locale));
// A diagram a newer build wrote loads empty and is never saved over; say why, in the persisted language.
// A v1 diagram the v2 write was refused for (storage full) stays in v1 and still opens; tell the user why.
const bootWarnings = [
  ...(isRichGraphWriteBlocked() ? [t('storage.newerVersion')] : []),
  ...(storageMigrationFailures() > 0 ? [t('errors.storageFull')] : []),
];
if (bootWarnings.length > 0) useAppStore.setState({ bpmnImportWarnings: bootWarnings });
