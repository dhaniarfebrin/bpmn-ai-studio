import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ChevronDown,
  Download,
  FileCode2,
  FileImage,
  FolderOpen,
  ImageDown,
  MessageSquareText,
  PanelRight,
  Settings,
  Upload,
} from 'lucide-react';
import { EngineTarget } from '@/features/bpmn/EngineTarget';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';

// One look for every control in the bar: 32px, ghost until hover, 16px icon.
const BAR_BUTTON =
  'inline-flex h-8 shrink-0 items-center gap-2 rounded-lg px-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-600';
const ICON = 'h-4 w-4 shrink-0';

interface TopBarProps {
  diagramName: string;
  feedbackEnabled: boolean;
  onOpenDiagrams: () => void;
  onOpenSettings: () => void;
  onOpenFeedback: () => void;
}

function Label({ children }: { children: ReactNode }) {
  return <span className="hidden lg:inline">{children}</span>;
}

function Divider() {
  return <div className="mx-1 h-4 w-px shrink-0 bg-slate-200" aria-hidden="true" />;
}

function ExportMenu() {
  const t = useT();
  const { canvasActions, canvasReady } = useBpmnModeler();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const items = [
    { label: t('canvas.exportBpmn'), icon: FileCode2, run: canvasActions.exportBpmn },
    { label: t('canvas.exportSvg'), icon: FileImage, run: canvasActions.exportSvg },
    { label: t('canvas.exportPng'), icon: ImageDown, run: canvasActions.exportPng },
  ];

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        disabled={!canvasReady}
        className={`${BAR_BUTTON} ${open ? 'bg-slate-100 text-slate-900' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('topbar.export')}
        title={t('topbar.export')}
      >
        <Download className={ICON} />
        <Label>{t('topbar.export')}</Label>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t('topbar.export')}
          className="absolute right-0 top-full z-40 mt-2 w-48 rounded-xl border border-slate-200 bg-white p-1 shadow-[0_8px_24px_rgba(15,23,42,0.12)]"
        >
          {items.map(({ label, icon: Icon, run }) => (
            <button
              key={label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                void run();
              }}
              className="flex h-9 w-full items-center gap-2 rounded-lg px-2 text-left text-sm text-slate-700 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <Icon className={`${ICON} text-slate-500`} />
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The solid top bar: document on the left (name, engine), file and app actions on the right. */
export function TopBar({
  diagramName,
  feedbackEnabled,
  onOpenDiagrams,
  onOpenSettings,
  onOpenFeedback,
}: TopBarProps) {
  const t = useT();
  const { canvasActions, canvasReady } = useBpmnModeler();
  const assistantBusy = useAppStore((state) => state.assistantBusy);
  const propertiesCollapsed = useAppStore((state) => state.propertiesPanelCollapsed);
  const togglePropertiesPanel = useAppStore((state) => state.togglePropertiesPanel);

  return (
    <header
      className="relative z-[45] flex h-12 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4"
      data-testid="app-header"
    >
      {/* Takes what the right group leaves and clips there, so a phone-width bar never lets the engine picker cover a button. */}
      <div className="-ml-1 flex h-full min-w-0 flex-1 items-center gap-1 overflow-hidden pl-1">
        <button
          type="button"
          onClick={onOpenDiagrams}
          className={`${BAR_BUTTON} min-w-0 max-w-64 text-slate-800`}
          aria-label={t('app.openDiagrams')}
          title={t('app.openDiagrams')}
        >
          <FolderOpen className={`${ICON} text-slate-500`} />
          <span className="truncate">{diagramName}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        </button>
        <Divider />
        <EngineTarget />
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={canvasActions.openImport}
          disabled={assistantBusy || !canvasReady}
          className={BAR_BUTTON}
          title={assistantBusy ? t('canvas.lockedWhileBusy') : t('canvas.import')}
          aria-label={t('canvas.import')}
        >
          <Upload className={ICON} />
          <Label>{t('topbar.import')}</Label>
        </button>
        <ExportMenu />
        <Divider />
        {feedbackEnabled && (
          <button
            type="button"
            onClick={onOpenFeedback}
            className={BAR_BUTTON}
            aria-label={t('feedback.open')}
            title={t('feedback.open')}
          >
            <MessageSquareText className={ICON} />
          </button>
        )}
        <button
          type="button"
          onClick={onOpenSettings}
          className={BAR_BUTTON}
          aria-label={t('app.openSettings')}
          title={t('app.openSettings')}
        >
          <Settings className={ICON} />
        </button>
        <button
          type="button"
          onClick={togglePropertiesPanel}
          className={`${BAR_BUTTON} ${propertiesCollapsed ? '' : 'bg-slate-100 text-slate-900'}`}
          title={propertiesCollapsed ? t('canvas.showProperties') : t('canvas.hideProperties')}
          aria-label={propertiesCollapsed ? t('canvas.showPropertiesPanel') : t('canvas.hidePropertiesPanel')}
        >
          <PanelRight className={ICON} />
          <Label>{t('topbar.properties')}</Label>
        </button>
      </div>
    </header>
  );
}
