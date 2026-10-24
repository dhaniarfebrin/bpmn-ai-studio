import { lazy, Suspense, useState } from 'react';
import { Settings } from 'lucide-react';
import { SettingsModal } from '@/components/SettingsModal';
import { ChatWindow } from '@/features/chat/ChatWindow';
import { BpmnModelerProvider } from '@/features/bpmn/BpmnModelerContext';
import { useAppStore } from '@/store/useAppStore';
import './App.css';

const BpmnCanvas = lazy(() =>
  import('@/features/bpmn/BpmnCanvas').then((module) => ({ default: module.BpmnCanvas })),
);

function App() {
  const isConfigured = useAppStore((state) => state.isConfigured);
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <div className="relative h-screen w-full overflow-hidden bg-slate-100">
      <BpmnModelerProvider>
        {/* Full-bleed canvas */}
        <div className="absolute inset-0">
          <Suspense fallback={<div className="h-full w-full bg-slate-50" aria-label="Loading canvas" />}>
            <BpmnCanvas />
          </Suspense>
        </div>

        {/* Floating chat overlays (response panel + prompt card + lane modal) */}
        <ChatWindow />

        {/* Floating settings icon — top-right */}
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="absolute top-4 right-4 z-10 w-9 h-9 flex items-center justify-center bg-white border border-slate-200 rounded-full shadow-md text-slate-600 hover:text-slate-900 hover:bg-slate-50"
          aria-label="Open settings"
        >
          <Settings className="w-4 h-4" />
        </button>
      </BpmnModelerProvider>

      <SettingsModal open={!isConfigured || settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  );
}

export default App;
