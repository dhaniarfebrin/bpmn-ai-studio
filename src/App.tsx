import { useState, useEffect } from 'react';
import { Workflow, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SettingsModal } from '@/components/SettingsModal';
import { ChatWindow } from '@/features/chat/ChatWindow';
import { BpmnCanvas } from '@/features/bpmn/BpmnCanvas';
import { BpmnModelerProvider } from '@/features/bpmn/BpmnModelerContext';
import { useAppStore } from '@/store/useAppStore';
import './App.css';

function App() {
  const isConfigured = useAppStore((state) => state.isConfigured);
  const [settingsOpen, setSettingsOpen] = useState(!isConfigured);

  useEffect(() => {
    setSettingsOpen(!isConfigured);
  }, [isConfigured]);

  return (
    <div className="h-screen w-full flex flex-col bg-white">
      {/* Top Navbar */}
      <nav className="flex items-center justify-between h-14 px-4 border-b border-slate-200 bg-white">
        {/* Left: Logo & Title */}
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center">
            <Workflow className="w-5 h-5 text-white" />
          </div>
          <span className="text-lg font-semibold text-slate-900">BPMN AI Studio</span>
        </div>

        {/* Right: Settings Button */}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setSettingsOpen(true)}
          className="text-slate-600 hover:text-slate-900 hover:bg-slate-100"
        >
          <Settings className="w-4 h-4" />
        </Button>
      </nav>

      {/* Main Content - Grid Layout */}
      <BpmnModelerProvider>
        <div className="flex-1 overflow-hidden grid grid-cols-[30%_70%]">
          {/* Left Column - 30% Chat */}
          <div className="border-r border-slate-200 bg-white overflow-hidden">
            <ChatWindow />
          </div>

          {/* Right Column - 70% Canvas */}
          <div className="bg-slate-50 overflow-hidden">
            <BpmnCanvas />
          </div>
        </div>
      </BpmnModelerProvider>

      <SettingsModal open={settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  );
}

export default App;
