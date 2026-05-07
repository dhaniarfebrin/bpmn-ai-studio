import { useState, useEffect } from 'react';
import { SettingsModal } from '@/components/SettingsModal';
import { ChatWindow } from '@/features/chat/ChatWindow';
import { BpmnCanvas } from '@/features/bpmn/BpmnCanvas';
import { useAppStore } from '@/store/useAppStore';
import './App.css';

function App() {
  const { isConfigured } = useAppStore();
  const [settingsOpen, setSettingsOpen] = useState(!isConfigured);

  useEffect(() => {
    setSettingsOpen(!isConfigured);
  }, [isConfigured]);

  return (
    <div className="h-screen flex flex-col">
      <div className="flex flex-1 overflow-hidden">
        {/* Left Column - 30% */}
        <div className="w-[30%] border-r border-gray-300 bg-white p-4">
          <ChatWindow />
        </div>

        {/* Right Column - 70% */}
        <div className="w-[70%] bg-gray-100 p-4">
          <BpmnCanvas />
        </div>
      </div>

      <SettingsModal open={settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  );
}

export default App;

