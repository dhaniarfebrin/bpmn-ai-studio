import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface AppState {
  apiKey: string;
  isConfigured: boolean;
  propertiesPanelCollapsed: boolean;
  setApiKey: (key: string) => void;
  togglePropertiesPanel: () => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      apiKey: '',
      isConfigured: false,
      propertiesPanelCollapsed: false,
      setApiKey: (key: string) => set({ apiKey: key, isConfigured: !!key }),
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
