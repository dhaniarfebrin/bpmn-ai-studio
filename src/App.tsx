import { lazy, Suspense, useEffect, useState } from 'react';
import type { ComponentProps } from 'react';
import { SettingsModal } from '@/components/SettingsModal';
import { DiagramsModal } from '@/components/DiagramsModal';
import { FeedbackDialog } from '@/components/FeedbackDialog';
import { SmallScreenNotice } from '@/components/SmallScreenNotice';
import { OnboardingGate } from '@/components/OnboardingGate';
import { BackupReminder } from '@/components/BackupReminder';
import { CanvasOverlay } from '@/components/CanvasOverlay';
import { TopBar } from '@/components/TopBar';
import { NoticeProvider } from '@/components/notices';
import { useCloseTabGuard } from '@/components/useCloseTabGuard';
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
import { BpmnModelerProvider, useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { useAppStore } from '@/store/useAppStore';
import { getActiveDiagramName } from '@/lib/workspace';
import { watchOtherTabs } from '@/lib/tabSync';
import { useT } from '@/i18n';
import './App.css';

// Set per deployment (for example a Google Form link); the feedback button is hidden without it.
const FEEDBACK_URL: string = import.meta.env.VITE_FEEDBACK_URL ?? '';

const BpmnCanvas = lazy(() =>
  import('@/features/bpmn/BpmnCanvas').then((module) => ({ default: module.BpmnCanvas })),
);

// Inside the modeler provider: the diagram menu starts a reset through the canvas.
function DiagramsDialog(props: Omit<ComponentProps<typeof DiagramsModal>, 'onReset'>) {
  const { canvasActions } = useBpmnModeler();
  return <DiagramsModal {...props} onReset={canvasActions.requestReset} />;
}

function App() {
  const t = useT();
  const locale = useAppStore((state) => state.locale);
  const isConfigured = useAppStore((state) => state.isConfigured);
  const hasAcknowledgedPrivacy = useAppStore((state) => state.hasAcknowledgedPrivacy);
  const acknowledgePrivacy = useAppStore((state) => state.acknowledgePrivacy);
  const assistantBusy = useAppStore((state) => state.assistantBusy);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [diagramsOpen, setDiagramsOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [diagramName, setDiagramName] = useState(getActiveDiagramName);
  const [setupSuppressed, setSetupSuppressed] = useState(false);
  const [staleTab, setStaleTab] = useState(false);

  useEffect(() => watchOtherTabs(() => setStaleTab(true)), []);
  useCloseTabGuard(assistantBusy);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-slate-100">
      <BpmnModelerProvider>
        <NoticeProvider>
        <TopBar
          diagramName={diagramName}
          feedbackEnabled={FEEDBACK_URL !== ''}
          onOpenDiagrams={() => setDiagramsOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenFeedback={() => setFeedbackOpen(true)}
        />

        <main className="relative min-h-0 flex-1">
          {/* Full-bleed canvas */}
          <div className="absolute inset-0">
            <Suspense fallback={<div className="h-full w-full bg-slate-50" aria-label={t('app.loadingCanvas')} />}>
              <BpmnCanvas />
            </Suspense>
          </div>

          {/* Floating layer over the canvas area: notice stack on top, chat (response panel + prompt card) below */}
          <CanvasOverlay>
            <ChatWindow />
          </CanvasOverlay>
        </main>
        {FEEDBACK_URL && (
          <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} formUrl={FEEDBACK_URL} />
        )}
        <SmallScreenNotice />
        {/* Keyed on the dialog so the reminder re-checks after a backup is downloaded. */}
        <BackupReminder key={String(diagramsOpen)} onOpenDiagrams={() => setDiagramsOpen(true)} />
        <DiagramsDialog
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
        </NoticeProvider>
      </BpmnModelerProvider>
    </div>
  );
}

export default App;
