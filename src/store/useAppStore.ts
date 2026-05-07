import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface AppState {
  apiKey: string;
  isConfigured: boolean;
  setApiKey: (key: string) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      apiKey: '',
      isConfigured: false,
      setApiKey: (key: string) => set({ apiKey: key, isConfigured: !!key }),
    }),
    {
      name: 'bpmn-ai-storage',
    }
  )
);
