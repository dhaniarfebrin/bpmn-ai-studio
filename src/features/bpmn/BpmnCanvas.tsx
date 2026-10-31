import { useRef, useState, useCallback, useEffect } from 'react';
import type { ChangeEvent } from 'react';
import { ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';
import '@bpmn-io/properties-panel/dist/assets/properties-panel.css';

import { emptyBpmnXML } from '@/lib/constants';
import { useAppStore } from '@/store/useAppStore';
import { clearCanvasDraft } from '@/lib/canvasDraftStorage';
import { clearArrangedByHand } from '@/lib/arrangedByHand';
import { fitCanvas, refitIfCovered } from './canvasSync';
import { useBpmnModeler } from './BpmnModelerContext';
import { ResetConfirmModal } from '@/components/ResetConfirmModal';
import { ExportLossyModal } from '@/components/ExportLossyModal';
import { lossySummary } from '@/lib/engineLossy';
import { exportBpmn, exportPng, exportSvg } from './canvasExport';
import { useCanvasDraft } from './useCanvasDraft';
import { TidyLayoutButton } from './TidyLayoutButton';
import { IssueSection, Notice, NoticeSlots } from '@/components/notices';
import { useModelerLifecycle } from './useModelerLifecycle';
import { t, useT } from '@/i18n';

const VIEW_BUTTON =
  'flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-500';

// Both cards fade and slide in about 200ms; wait a little longer, then re-check what the cards now cover.
const SHEET_SLIDE_MS = 260;

export function BpmnCanvas() {
  // Re-render on locale change; the module-level t reads the same locale.
  useT();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { attachDraft, forgetSavedDraft } = useCanvasDraft();
  const {
    containerRef,
    propertiesPanelRef,
    modelerRef,
    canvasRef,
    zoom,
    updateZoomLevel,
  } = useModelerLifecycle(attachDraft);

  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [isExportLossyOpen, setIsExportLossyOpen] = useState(false);

  const { importBpmnFile, ensureModelerTarget, syncPlaceholders, setCanvasActions } = useBpmnModeler();
  const propertiesPanelCollapsed = useAppStore(
    (state) => state.propertiesPanelCollapsed
  );
  const assistantSheetCollapsed = useAppStore((state) => state.assistantSheetCollapsed);
  const clearRichGraph = useAppStore((state) => state.clearRichGraph);
  const bpmnImportWarnings = useAppStore((state) => state.bpmnImportWarnings);
  const engineLossy = useAppStore((state) => state.engineLossy);
  const markEngineLossySeen = useAppStore((state) => state.markEngineLossySeen);
  const resetEngineLossy = useAppStore((state) => state.resetEngineLossy);
  const diagramTarget = useAppStore((state) => state.richGraph?.target);
  const setBpmnImportWarnings = useAppStore(
    (state) => state.setBpmnImportWarnings
  );

  // The canvas area changes width when the properties panel or the Assistant sheet slides in or out:
  // once the slide ends, re-measure, and fit again only if an element ended up under the floating
  // chrome; a zoom the user chose is kept otherwise.
  const lastSheetState = useRef({ propertiesPanelCollapsed, assistantSheetCollapsed });
  useEffect(() => {
    const last = lastSheetState.current;
    if (last.propertiesPanelCollapsed === propertiesPanelCollapsed && last.assistantSheetCollapsed === assistantSheetCollapsed) return;
    lastSheetState.current = { propertiesPanelCollapsed, assistantSheetCollapsed };
    const timer = window.setTimeout(() => {
      if (!modelerRef.current || !canvasRef.current) return;
      canvasRef.current.resized();
      refitIfCovered(modelerRef.current);
      updateZoomLevel();
    }, SHEET_SLIDE_MS);
    return () => window.clearTimeout(timer);
  }, [propertiesPanelCollapsed, assistantSheetCollapsed, canvasRef, modelerRef, updateZoomLevel]);

  const handleZoomIn = () => {
    if (canvasRef.current) {
      const currentZoom = canvasRef.current.zoom();
      const newZoom = Math.min(currentZoom + 0.2, 5);
      canvasRef.current.zoom(newZoom);
      updateZoomLevel();
    }
  };

  const handleZoomOut = () => {
    if (canvasRef.current) {
      const currentZoom = canvasRef.current.zoom();
      const newZoom = Math.max(currentZoom - 0.2, 0.2);
      canvasRef.current.zoom(newZoom);
      updateZoomLevel();
    }
  };

  const handleZoomFit = () => {
    if (modelerRef.current) {
      fitCanvas(modelerRef.current, 0);
      updateZoomLevel();
    }
  };

  // Settings the app could not keep that the user has not dismissed yet (plain BPMN never reports).
  const unseenLossy = engineLossy.length > 0 && diagramTarget !== undefined && diagramTarget !== 'none';
  const lossyLine = unseenLossy ? lossySummary(engineLossy, diagramTarget) : null;

  const handleExportBpmn = async () => {
    if (!modelerRef.current) return;
    // Steps added by hand since the last render have no placeholders yet: give them theirs first.
    await syncPlaceholders();
    // The file would miss settings the user was told about but did not dismiss: ask once.
    if (unseenLossy) {
      setIsExportLossyOpen(true);
      return;
    }
    await exportBpmn(modelerRef.current);
  };

  const handleExportAnyway = async () => {
    markEngineLossySeen();
    if (modelerRef.current) await exportBpmn(modelerRef.current);
  };

  const dismissBanner = () => {
    setBpmnImportWarnings([]);
    markEngineLossySeen();
  };

  const handleExportSvg = async () => {
    if (!modelerRef.current) return;
    await exportSvg(modelerRef.current);
  };

  const handleExportPng = async () => {
    if (!modelerRef.current) return;
    await exportPng(modelerRef.current);
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!/\.bpmn$/i.test(file.name)) {
      setBpmnImportWarnings([t('canvas.importNeedsBpmn')]);
      return;
    }
    try {
      const xml = await file.text();
      await importBpmnFile(xml, file.name);
    } catch (err) {
      if (err instanceof Error && err.message === 'BPMN importer is not ready') {
        setBpmnImportWarnings([t('canvas.importNotReady')]);
      }
    }
  };

  const handleResetDiagram = useCallback(async () => {
    if (modelerRef.current) {
      try {
        clearRichGraph();
        clearCanvasDraft();
        clearArrangedByHand();
        forgetSavedDraft();
        resetEngineLossy();
        // The blank diagram is plain BPMN: a canvas built for an engine's extension package is
        // replaced first, as when a diagram of another target is loaded (modelerRef follows).
        ensureModelerTarget('none');
        await modelerRef.current.importXML(emptyBpmnXML);
        modelerRef.current.get('importWarnings')?.clear();
        fitCanvas(modelerRef.current);
        updateZoomLevel();
      } catch (err) {
        console.error('Failed to reset diagram:', err);
      }
    }
  }, [clearRichGraph, ensureModelerTarget, forgetSavedDraft, modelerRef, resetEngineLossy, updateZoomLevel]);

  // The top bar runs these; the canvas keeps the modeler and the dialogs they open.
  useEffect(() => {
    setCanvasActions({
      openImport: () => fileInputRef.current?.click(),
      exportBpmn: handleExportBpmn,
      exportSvg: handleExportSvg,
      exportPng: handleExportPng,
      requestReset: () => setIsResetModalOpen(true),
    });
  });
  useEffect(() => () => setCanvasActions(null), [setCanvasActions]);

  return (
    <div className="bpmn-root relative h-full w-full overflow-hidden" data-props-open={!propertiesPanelCollapsed}>
      {/* Full-bleed canvas: the dotted grid shows around every floating card */}
      <div className="canvas-area absolute inset-0 overflow-hidden">
        {/* The container for the BPMN canvas */}
        <div ref={containerRef} className="w-full h-full" />
        <input
          ref={fileInputRef}
          type="file"
          accept=".bpmn,application/xml,text/xml"
          className="hidden"
          onChange={handleImportFile}
          aria-label={t('canvas.importFileLabel')}
        />

        {/* Toasts and the issues card live in the canvas area, so they follow it when a sheet opens */}
        <NoticeSlots />

        {/* Import warnings, one section of the issues card */}
        {(bpmnImportWarnings.length > 0 || lossyLine) && (
          <Notice slot="issue" order={1}>
            <IssueSection
              testId="import-banner"
              title={t('issues.import')}
              onDismiss={dismissBanner}
              dismissLabel={t('canvas.dismissWarnings')}
            >
              {lossyLine && (
                <div className="font-medium text-slate-800" data-testid="engine-lossy-warning">
                  {lossyLine}
                </div>
              )}
              {bpmnImportWarnings.slice(0, 3).map((warning, index) => (
                <div key={index} className="truncate" title={warning}>
                  {warning}
                </div>
              ))}
              {bpmnImportWarnings.length > 3 && (
                <div className="text-slate-500">{t('canvas.moreWarnings', { n: bpmnImportWarnings.length - 3 })}</div>
              )}
            </IssueSection>
          </Notice>
        )}

        {/* View cluster: zoom and fit, bottom right next to the bpmn.io watermark */}
        <div
          data-testid="zoom-toolbar"
          role="toolbar"
          aria-label={t('canvas.viewControls')}
          className="view-cluster absolute bottom-3 z-10 flex h-10 items-center gap-0.5 rounded-full border border-slate-200/80 bg-white/95 p-1 shadow-[0_2px_8px_rgba(15,23,42,0.06)] backdrop-blur"
          data-chrome="bottom"
        >
          <button
            onClick={handleZoomOut}
            className={VIEW_BUTTON}
            title={t('canvas.zoomOut')}
            aria-label={t('canvas.zoomOut')}
          >
            <ZoomOut className="h-4 w-4" />
          </button>

          <div className="min-w-[2.75rem] select-none text-center text-xs font-medium tabular-nums text-slate-600">
            {Math.round(zoom * 100)}%
          </div>

          <button
            onClick={handleZoomIn}
            className={VIEW_BUTTON}
            title={t('canvas.zoomIn')}
            aria-label={t('canvas.zoomIn')}
          >
            <ZoomIn className="h-4 w-4" />
          </button>

          <div className="mx-1 h-4 w-px bg-slate-200" aria-hidden="true" />

          <button
            onClick={handleZoomFit}
            className={VIEW_BUTTON}
            title={t('canvas.fit')}
            aria-label={t('canvas.fit')}
          >
            <Maximize2 className="h-4 w-4" />
          </button>

          <TidyLayoutButton className={VIEW_BUTTON} />
        </div>
      </div>

      {/* Official bpmn-js Properties Panel: a floating card on the right, scrollable inside; the top bar holds
          its toggle. Hidden, it is out of the a11y tree and the layout measures skip it. */}
      <div
        data-testid="properties-panel"
        data-chrome="right"
        className={`absolute bottom-3 right-3 top-16 z-20 flex w-[var(--right-w)] flex-col overflow-hidden rounded-card border border-hair bg-surface shadow-card transition-[opacity,transform,visibility] duration-200 ease-out motion-reduce:transition-none ${
          propertiesPanelCollapsed ? 'invisible translate-x-4 opacity-0' : 'visible translate-x-0 opacity-100'
        }`}
      >
        <div ref={propertiesPanelRef} className="min-h-0 w-full flex-1 overflow-y-auto bg-white" />
      </div>

      <ResetConfirmModal
        open={isResetModalOpen}
        onOpenChange={setIsResetModalOpen}
        onConfirm={handleResetDiagram}
      />

      <ExportLossyModal
        open={isExportLossyOpen}
        onOpenChange={setIsExportLossyOpen}
        summary={lossyLine ?? ''}
        onConfirm={handleExportAnyway}
      />
    </div>
  );
}
