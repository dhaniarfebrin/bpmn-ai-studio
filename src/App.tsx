import { lazy, Suspense, useEffect, useState } from 'react';
import type { ComponentProps } from 'react';
import { SettingsModal } from '@/components/SettingsModal';
import { ConnectAiDialog } from '@/components/ConnectAiDialog';
import { DiagramsModal } from '@/components/DiagramsModal';
import { FeedbackDialog } from '@/components/FeedbackDialog';
import { SmallScreenNotice } from '@/components/SmallScreenNotice';
import { OnboardingGate } from '@/components/OnboardingGate';
import { BackupReminder } from '@/components/BackupReminder';
import { StorageNotices } from '@/features/storage/StorageNotices';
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
import { FirstRunSetup } from '@/features/cloud/FirstRunSetup';
import { getCloud } from '@/features/cloud/cloudRuntime';
import { useCloudSignedIn } from '@/features/cloud/useCloudSignedIn';
import { useRememberWorkspace } from '@/features/workspace/useRememberWorkspace';
import { useAppStore } from '@/store/useAppStore';
import { getActiveDiagramName } from '@/lib/workspace';
import { watchOtherTabs } from '@/lib/tabSync';
import { useT } from '@/i18n';
import { getChatgptReturn } from '@/lib/chatgpt/status';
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
  // A sign-in that came back without a connection reopens the dialog, which says why.
  const [connectOpen, setConnectOpen] = useState(() => !['connected', null].includes(getChatgptReturn()));
  const [diagramsOpen, setDiagramsOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [diagramName, setDiagramName] = useState(getActiveDiagramName);
  const [setupSuppressed, setSetupSuppressed] = useState(false);
  // With cloud on, first run is a short guided setup instead of the provider form.
  const cloudOn = getCloud() !== null;
  const cloudSignedIn = useCloudSignedIn();
  const [staleTab, setStaleTab] = useState(false);

  useEffect(() => watchOtherTabs(() => setStaleTab(true)), []);
  useCloseTabGuard(assistantBusy);
  useRememberWorkspace();

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  return (
    <div className="relative h-screen w-full overflow-hidden bg-canvas">
      <BpmnModelerProvider>
        <NoticeProvider>
        <TopBar
          diagramName={diagramName}
          feedbackEnabled={FEEDBACK_URL !== ''}
          onOpenDiagrams={() => setDiagramsOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenFeedback={() => setFeedbackOpen(true)}
        />

        {/* A full-bleed canvas; the top bar, the Assistant, the palette, the properties panel and the view
            cluster all float over it as rounded cards. */}
        <main className="app-main absolute inset-0">
          <Suspense fallback={<div className="h-full w-full bg-canvas" aria-label={t('app.loadingCanvas')} />}>
            <BpmnCanvas />
          </Suspense>
          <ChatWindow onOpenConnect={() => setConnectOpen(true)} />
        </main>
        {FEEDBACK_URL && (
          <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} formUrl={FEEDBACK_URL} />
        )}
        <SmallScreenNotice />
        {/* Keyed on the dialog so the reminder re-checks after a backup is downloaded. Its text says the data is only in this browser, which is not true once signed in and synced. */}
        {!cloudSignedIn && <BackupReminder key={String(diagramsOpen)} onOpenDiagrams={() => setDiagramsOpen(true)} />}
        <StorageNotices />
        <DiagramsDialog
          open={diagramsOpen}
          onOpenChange={setDiagramsOpen}
          onChanged={() => setDiagramName(getActiveDiagramName())}
        />

        <OnboardingGate
          open={!hasAcknowledgedPrivacy}
          onAcknowledge={acknowledgePrivacy}
        />

        {cloudOn && (
          <FirstRunSetup
            open={hasAcknowledgedPrivacy && !isConfigured && !setupSuppressed && !connectOpen}
            onClose={() => setSetupSuppressed(true)}
            onUseKey={() => setConnectOpen(true)}
          />
        )}

        <SettingsModal
          open={hasAcknowledgedPrivacy && settingsOpen}
          onOpenChange={(open) => {
            setSettingsOpen(open);
            if (!open) setSetupSuppressed(true);
          }}
        />

        <ConnectAiDialog
          open={
            hasAcknowledgedPrivacy &&
            (connectOpen || (!cloudOn && !isConfigured && !setupSuppressed))
          }
          onOpenChange={(open) => {
            setConnectOpen(open);
            // Closing without a key is allowed: the top bar (sign-in, import, samples) must stay reachable.
            if (!open) setSetupSuppressed(true);
          }}
          onExploreSample={() => {
            setSetupSuppressed(true);
            setConnectOpen(false);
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
