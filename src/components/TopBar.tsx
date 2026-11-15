import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  Clapperboard,
  Download,
  FileCode2,
  FileImage,
  FileArchive,
  FileText,
  BookOpen,
  ImageDown,
  MessageSquare,
  PanelRight,
  ScrollText,
  Settings,
  Table2,
  Upload,
} from 'lucide-react';
import { IssuesChip } from '@/components/IssuesChip';
import { EngineTarget } from '@/features/bpmn/EngineTarget';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { useDmnStore } from '@/features/dmn/dmnStore';
import { openFormsWorkspace } from '@/features/forms/formsEntry';
import { useFormsStore } from '@/features/forms/formsStore';
import { useReqdocStore } from '@/features/reqdoc/reqdocStore';
import { useVideoStore } from '@/features/video/videoStore';
import { useTaskRows } from '@/features/forms/taskRows';
import { getCloudConfig } from '@/lib/cloud/config';
import { exportGate } from '@/lib/exportGate';
import { graphTarget } from '@/lib/graphTarget';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';

// The cloud control (and the sign-in SDK behind it) is its own chunk, fetched only when VITE_API_URL is set.
const CloudControl = lazy(() => import('@/features/cloud/CloudControl').then((m) => ({ default: m.CloudControl })));
const CLOUD_ENABLED = getCloudConfig() !== null;

// The bar floats: each cluster is a pill on the canvas (hairline, soft shadow), not a bar across the screen.
// Every control is an `fl-btn` (32px, ghost until hover, 16px icon); the look lives in styles/float.css.
const PILL = 'fl-pill pointer-events-auto';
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

// Opens the form workspace; the badge counts the User Tasks that have a form. Hidden while the diagram has no User Task.
function FormsButton() {
  const t = useT();
  const { getModeler } = useBpmnModeler();
  const { rows } = useTaskRows();
  const open = useFormsStore((state) => state.workspaceOpen);
  const pending = useFormsStore((state) => state.review !== null);
  if (rows.length === 0) return null;
  const count = rows.filter((row) => row.status !== 'none').length;
  const title =
    count === 0
      ? t('forms.topbar.none')
      : t('forms.topbar.title', { n: count, total: rows.length });
  return (
    <button
      type="button"
      onClick={() => openFormsWorkspace(rows, getModeler)}
      className={`fl-btn ${open ? 'on' : ''}`}
      title={title}
      aria-label={t('forms.topbar.forms')}
      data-testid="forms-button"
    >
      <FileText className={ICON} />
      <Label>{t('forms.topbar.forms')}</Label>
      {count > 0 && (
        <span
          className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--accent-soft)] px-[5px] text-[11.5px] font-semibold leading-none text-[var(--accent)]"
          data-testid="forms-count"
        >
          {count}
        </span>
      )}
      {pending && <span className="ft-dot" aria-hidden="true" data-testid="forms-pending" />}
    </button>
  );
}

// Opens the Decisions workspace; the badge counts the decisions of this diagram.
function DecisionsButton() {
  const t = useT();
  const count = useDmnStore((state) => state.count);
  const open = useDmnStore((state) => state.workspaceOpen);
  useEffect(() => {
    useDmnStore.getState().reload();
  }, []);
  const title = count === 0 ? t('dmn.topbar.decisions.new') : t('dmn.topbar.decisions.title');
  return (
    <button
      type="button"
      onClick={() => useDmnStore.getState().openWorkspace()}
      className={`fl-btn ${open ? 'on' : ''}`}
      title={title}
      aria-label={t('dmn.topbar.decisions')}
      data-testid="decisions-button"
    >
      <Table2 className={ICON} />
      <Label>{t('dmn.topbar.decisions')}</Label>
      {count > 0 && (
        <span
          className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--accent-soft)] px-[5px] text-[11.5px] font-semibold leading-none text-[var(--accent)]"
          data-testid="decisions-count"
        >
          {count}
        </span>
      )}
    </button>
  );
}

function Divider() {
  return <div className="fl-sep" aria-hidden="true" />;
}

// The app mark: a small indigo tile with a spark, as in the mockup.
function Mark() {
  return (
    <div
      className="ml-px mr-1 flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[9px] bg-gradient-to-br from-indigo-500 to-indigo-700 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.15)]"
      aria-hidden="true"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="#fff">
        <path d="M12 2.5l2.3 6.2 6.2 2.3-6.2 2.3L12 19.5l-2.3-6.2L3.5 11l6.2-2.3z" />
      </svg>
    </div>
  );
}

function ExportMenu() {
  const t = useT();
  const { canvasActions, canvasReady } = useBpmnModeler();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const hasDecisions = useDmnStore((state) => state.xml !== null);
  const hasDiagram = useAppStore((state) => state.richGraph !== null);
  const target = useAppStore((state) => graphTarget(state.richGraph));
  const { rows } = useTaskRows();
  const gateState = {
    hasDiagram,
    hasDecisions,
    target,
    userTaskCount: rows.length,
    formCount: rows.filter((row) => row.status !== 'none').length,
  };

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
    { label: t('canvas.exportBpmn'), icon: FileCode2, run: canvasActions.exportBpmn, gate: exportGate(gateState, 'bpmn') },
    {
      label: t('canvas.exportFormsZip'),
      icon: FileArchive,
      // fflate and the form converter load when the zip is made, not with the top bar.
      run: canvasActions.exportFormsZip,
      gate: exportGate(gateState, 'zip'),
    },
    { label: t('canvas.exportSvg'), icon: FileImage, run: canvasActions.exportSvg, gate: exportGate(gateState, 'svg') },
    { label: t('canvas.exportPng'), icon: ImageDown, run: canvasActions.exportPng, gate: exportGate(gateState, 'png') },
    {
      label: t('dmn.export'),
      icon: Table2,
      // dmn-moddle loads when decisions are exported, not with the top bar.
      run: () => import('@/features/dmn/dmnFiles').then((m) => m.exportDmn()),
      gate: exportGate(gateState, 'dmn'),
    },
    {
      label: t('reqdoc.export'),
      icon: ScrollText,
      // The workspace, the builder and the renderers load when it opens, not with the top bar.
      run: () => useReqdocStore.getState().openWorkspace(),
      gate: exportGate(gateState, 'reqdoc'),
    },
    {
      label: t('video.export'),
      icon: Clapperboard,
      // The dialog, the scenario builder and the encoder load when it opens or renders, not with the top bar.
      run: () => useVideoStore.getState().openDialog(),
      gate: exportGate(gateState, 'video'),
      // No WebCodecs, no video: the item is not offered at all.
      hidden: typeof VideoEncoder === 'undefined',
    },
  ].filter((item) => !('hidden' in item && item.hidden));

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        disabled={!canvasReady}
        className="fl-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('topbar.export')}
        title={t('topbar.export')}
      >
        <Download className={ICON} />
        <Label>{t('topbar.export')}</Label>
        <ChevronDown className="-ml-0.5 h-3.5 w-3.5 shrink-0" />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t('topbar.export')}
          className="absolute right-0 top-full z-40 mt-2 w-56 rounded-nested border border-hair bg-surface p-1 shadow-pop"
        >
          {items.map(({ label, icon: Icon, run, gate }) => (
            <button
              key={label}
              type="button"
              role="menuitem"
              disabled={!gate.enabled}
              title={gate.reason ? t(gate.reason) : undefined}
              onClick={() => {
                setOpen(false);
                void run();
              }}
              className="flex h-8 w-full items-center gap-2 rounded-ctl px-2 text-left text-[13.5px] text-slate-600 hover:bg-surface-3 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <Icon className={ICON} />
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The floating top clusters: the document on the left (name, engine, issues), file and app actions on the right. */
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
      className="pointer-events-none absolute inset-x-0 top-0 z-[45] flex h-16 items-start justify-between gap-2 p-3"
      data-testid="app-header"
    >
      {/* Takes what the right pills leave and clips there, so a phone-width bar never lets the engine picker cover a button. */}
      <div className={`${PILL} min-w-0 overflow-hidden`} data-chrome="top">
        {CLOUD_ENABLED && (
          <a href="/app" className="fl-btn icon" aria-label={t('home.back')} title={t('home.back')} data-testid="back-home">
            <ArrowLeft className={ICON} />
          </a>
        )}
        <Mark />
        <button
          type="button"
          onClick={onOpenDiagrams}
          className="fl-btn min-w-0 max-w-64"
          aria-label={t('app.openDiagrams')}
          title={t('app.openDiagrams')}
        >
          <span className="truncate text-sm font-semibold text-slate-900">{diagramName}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0" />
        </button>
        <Divider />
        <EngineTarget />
        <IssuesChip />
        <FormsButton />
        <DecisionsButton />
      </div>

      <div className="flex shrink-0 gap-2">
        <div className={PILL} data-chrome="top">
          <button
            type="button"
            onClick={canvasActions.openImport}
            disabled={assistantBusy || !canvasReady}
            className="fl-btn"
            title={assistantBusy ? t('canvas.lockedWhileBusy') : t('canvas.import')}
            aria-label={t('canvas.import')}
          >
            <Upload className={ICON} />
            <Label>{t('topbar.import')}</Label>
          </button>
          <ExportMenu />
        </div>

        <div className={PILL} data-chrome="top">
          {CLOUD_ENABLED && (
            <Suspense fallback={null}>
              <CloudControl />
            </Suspense>
          )}
          {feedbackEnabled && (
            <button
              type="button"
              onClick={onOpenFeedback}
              className="fl-btn icon"
              aria-label={t('feedback.open')}
              title={t('feedback.open')}
            >
              <MessageSquare className={ICON} />
            </button>
          )}
          {/* Hidden from 1024 to 1279 px: the button labels appear there and the bar has no room for one more icon. */}
          <span className="contents lg:max-xl:hidden">
            <a
              href="/docs/"
              target="_blank"
              rel="noopener"
              className="fl-btn icon"
              aria-label={t('topbar.docs')}
              title={t('topbar.docs')}
            >
              <BookOpen className={ICON} />
            </a>
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="fl-btn icon"
            aria-label={t('app.openSettings')}
            title={t('app.openSettings')}
          >
            <Settings className={ICON} />
          </button>
        </div>

        <div className={PILL} data-chrome="top">
          <button
            type="button"
            onClick={togglePropertiesPanel}
            className={`fl-btn ${propertiesCollapsed ? '' : 'on'}`}
            title={propertiesCollapsed ? t('canvas.showProperties') : t('canvas.hideProperties')}
            aria-label={propertiesCollapsed ? t('canvas.showPropertiesPanel') : t('canvas.hidePropertiesPanel')}
            aria-pressed={!propertiesCollapsed}
          >
            <PanelRight className={ICON} />
            <Label>{t('topbar.properties')}</Label>
          </button>
        </div>
      </div>
    </header>
  );
}
