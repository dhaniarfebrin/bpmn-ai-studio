import { lazy, Suspense, useEffect, useState } from 'react';
import { FolderOpen, Settings } from 'lucide-react';
import { SettingsModal } from '@/components/SettingsModal';
import { DiagramsModal } from '@/components/DiagramsModal';
import { OnboardingGate } from '@/components/OnboardingGate';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ChatWindow } from '@/features/chat/ChatWindow';
import { BpmnModelerProvider } from '@/features/bpmn/BpmnModelerContext';
import { useAppStore } from '@/store/useAppStore';
import { getActiveDiagramName } from '@/lib/workspace';
import { watchOtherTabs } from '@/lib/tabSync';
import { useT } from '@/i18n';
import './App.css';

const BpmnCanvas = lazy(() =>
  import('@/features/bpmn/BpmnCanvas').then((module) => ({ default: module.BpmnCanvas })),
);

function App() {
  const t = useT();
  const locale = useAppStore((state) => state.locale);
  const isConfigured = useAppStore((state) => state.isConfigured);
  const hasAcknowledgedPrivacy = useAppStore((state) => state.hasAcknowledgedPrivacy);
  const acknowledgePrivacy = useAppStore((state) => state.acknowledgePrivacy);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [diagramsOpen, setDiagramsOpen] = useState(false);
  const [diagramName, setDiagramName] = useState(getActiveDiagramName);
  const [setupSuppressed, setSetupSuppressed] = useState(false);
  const [staleTab, setStaleTab] = useState(false);

  useEffect(() => watchOtherTabs(() => setStaleTab(true)), []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  return (
    <div className="relative h-screen w-full overflow-hidden bg-slate-100">
      <BpmnModelerProvider>
        {/* Full-bleed canvas */}
        <div className="absolute inset-0">
          <Suspense fallback={<div className="h-full w-full bg-slate-50" aria-label={t('app.loadingCanvas')} />}>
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
          aria-label={t('app.openSettings')}
        >
          <Settings className="w-4 h-4" />
        </button>

        {/* Diagrams — left of settings */}
        <button
          type="button"
          onClick={() => setDiagramsOpen(true)}
          className="absolute top-4 right-16 z-10 h-9 max-w-48 flex items-center gap-2 px-3 bg-white border border-slate-200 rounded-full shadow-md text-sm text-slate-600 hover:text-slate-900 hover:bg-slate-50"
          aria-label={t('app.openDiagrams')}
        >
          <FolderOpen className="w-4 h-4 shrink-0" />
          <span className="truncate">{diagramName}</span>
        </button>
        <DiagramsModal
          open={diagramsOpen}
          onOpenChange={setDiagramsOpen}
          onChanged={() => setDiagramName(getActiveDiagramName())}
        />

        <OnboardingGate
          open={!hasAcknowledgedPrivacy}
          onAcknowledge={acknowledgePrivacy}
        />

        <SettingsModal
          open={
            hasAcknowledgedPrivacy &&
            (settingsOpen || (!isConfigured && !setupSuppressed))
          }
          onOpenChange={setSettingsOpen}
          onExploreSample={() => {
            setSetupSuppressed(true);
            setSettingsOpen(false);
          }}
        />

        <Dialog open={staleTab} onOpenChange={() => {}}>
          <DialogContent
            // No dismiss path: this tab is stale, so reloading is the only safe way on.
            className="[&>button]:hidden"
            onEscapeKeyDown={(event) => event.preventDefault()}
            onInteractOutside={(event) => event.preventDefault()}
          >
            <DialogHeader>
              <DialogTitle>{t('app.staleTab.title')}</DialogTitle>
              <DialogDescription>{t('app.staleTab.body')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button onClick={() => location.reload()}>{t('common.reload')}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </BpmnModelerProvider>
    </div>
  );
}

export default App;
