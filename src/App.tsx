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
    <div className="h-screen w-full grid grid-cols-[30%_70%] overflow-hidden">
      {/* Left Column - 30% */}
      <div className="border-r border-gray-300 bg-white p-4">
        <ChatWindow />
      </div>

      {/* Right Column - 70% */}
      <div className="bg-gray-100 p-4">
        <BpmnCanvas />
      </div>

      <SettingsModal open={settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  );
}

export default App;

