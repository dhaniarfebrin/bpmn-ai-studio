import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ProviderId } from '@/lib/providers';
import type { ModelOption } from '@/lib/providerModels';

interface AppState {
  provider: ProviderId;
  apiKey: string;
  isConfigured: boolean;
  propertiesPanelCollapsed: boolean;
  availableModels: ModelOption[];
  setProvider: (provider: ProviderId) => void;
  setApiKey: (key: string) => void;
  setAvailableModels: (models: ModelOption[]) => void;
  togglePropertiesPanel: () => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      provider: 'openai',
      apiKey: '',
      isConfigured: false,
      propertiesPanelCollapsed: false,
      availableModels: [],
      setProvider: (provider: ProviderId) => set({ provider }),
      setApiKey: (key: string) =>
        set((state) => ({ apiKey: key, isConfigured: !!(key && state.provider) })),
      setAvailableModels: (models: ModelOption[]) => set({ availableModels: models }),
      togglePropertiesPanel: () =>
        set((state) => ({
          propertiesPanelCollapsed: !state.propertiesPanelCollapsed,
        })),
    }),
    {
      name: 'bpmn-ai-storage',
    }
  )
);
