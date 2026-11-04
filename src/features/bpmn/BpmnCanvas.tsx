import { useRef, useState, useCallback, useEffect } from 'react';
import type { ChangeEvent } from 'react';
import { Maximize2, Minus, Plus, X } from 'lucide-react';
import '@bpmn-io/properties-panel/dist/assets/properties-panel.css';

import { emptyBpmnXML } from '@/lib/constants';
import { useAppStore } from '@/store/useAppStore';
import { graphTarget } from '@/lib/graphTarget';
import { clearCanvasDraft } from '@/lib/canvasDraftStorage';
import { clearForms } from '@/lib/forms/formStorage';
import { clearReqdoc } from '@/lib/reqdoc/reqdocStorage';
import { clearArrangedByHand } from '@/lib/arrangedByHand';
import { fitCanvas, refitIfCovered } from './canvasSync';
import { useBpmnModeler } from './BpmnModelerContext';
import { ResetConfirmModal } from '@/components/ResetConfirmModal';
import { ExportLossyModal } from '@/components/ExportLossyModal';
import { lossySummary } from '@/lib/engineLossy';
import { exportBpmn, exportPng, exportSvg } from './canvasExport';
import { useCanvasDraft } from './useCanvasDraft';
import { TidyLayoutButton } from './TidyLayoutButton';
import { CanvasHint } from './CanvasHint';
import { EngineHint } from './EngineHint';
import { IssueSection, Notice, NoticeSlots } from '@/components/notices';
import { useModelerLifecycle } from './useModelerLifecycle';
import { attachEngineReadiness } from './useEngineReadiness';
import { EngineIssues } from './EngineIssues';
import { usePanelErrors } from './usePanelErrors';
import { usePlaceholderFields } from './usePlaceholderFields';
import { t, useT } from '@/i18n';
import { FormsHost } from '@/features/forms/FormsHost';
import { FormsTabs } from '@/features/forms/FormsTabs';
import { FormTab } from '@/features/forms/FormTab';
import { useFormsStore } from '@/features/forms/formsStore';
import { useVisibleTab } from '@/features/forms/useVisibleTab';
import { DecisionTab } from '@/features/dmn/DecisionTab';
import { DmnHost } from '@/features/dmn/DmnHost';
import { ReqDocHost } from '@/features/reqdoc/ReqDocHost';
import { VideoHost } from '@/features/video/VideoHost';
import { useDmnStore } from '@/features/dmn/dmnStore';

const VIEW_BUTTON = 'fl-btn icon';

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
  } = useModelerLifecycle(attachDraft, attachEngineReadiness);
  usePlaceholderFields(propertiesPanelRef, modelerRef);
  usePanelErrors();

  // User Task forms: the Form tab of the properties card, and the workspace and walkthrough modes of the canvas.
  const { tab: formTab } = useVisibleTab();
  const formWorkspaceOpen = useFormsStore((state) => state.workspaceOpen);
  const formWalkOpen = useFormsStore((state) => state.walkOpen);
  // The Decisions workspace: a mode of the canvas like the form workspace.
  const dmnWorkspaceOpen = useDmnStore((state) => state.workspaceOpen);
  const dmnDecisionCount = useDmnStore((state) => state.count);

  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [isExportLossyOpen, setIsExportLossyOpen] = useState(false);

  const { importBpmnFile, ensureModelerTarget, syncPlaceholders, setCanvasActions } = useBpmnModeler();
  const propertiesPanelCollapsed = useAppStore(
    (state) => state.propertiesPanelCollapsed
  );
  const togglePropertiesPanel = useAppStore((state) => state.togglePropertiesPanel);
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

  // The canvas area changes width when the properties panel or the Assistant sheet slides in or out. Once the slide
  // ends, re-measure. The Assistant card minimizing or reopening fits the diagram to the free canvas, as the design
  // shows; the properties card only fits again if an element ended up under the floating chrome, so a zoom the
  // user chose is kept.
  const lastSheetState = useRef({ propertiesPanelCollapsed, assistantSheetCollapsed });
  useEffect(() => {
    const last = lastSheetState.current;
    if (last.propertiesPanelCollapsed === propertiesPanelCollapsed && last.assistantSheetCollapsed === assistantSheetCollapsed) return;
    const assistantChanged = last.assistantSheetCollapsed !== assistantSheetCollapsed;
    lastSheetState.current = { propertiesPanelCollapsed, assistantSheetCollapsed };
    const timer = window.setTimeout(() => {
      if (!modelerRef.current || !canvasRef.current) return;
      canvasRef.current.resized();
      if (assistantChanged) fitCanvas(modelerRef.current);
      else refitIfCovered(modelerRef.current);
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

  const handleExportFormsZip = async () => {
    if (!modelerRef.current) return;
    await syncPlaceholders();
    const { exportFormsZip } = await import('@/features/forms/exportFormsZip');
    await exportFormsZip(modelerRef.current, graphTarget(useAppStore.getState().richGraph));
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
    if (/\.dmn$/i.test(file.name)) {
      // dmn-moddle and its migration load on first use, not with the canvas.
      try {
        const { importDmnFile } = await import('@/features/dmn/dmnFiles');
        await importDmnFile(file);
      } catch {
        setBpmnImportWarnings([t('dmn.import.unreadable')]);
      }
      return;
    }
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

  const handleResetDiagram = useCallback(async (alsoDecisions: boolean) => {
    if (alsoDecisions) await import('@/features/dmn/dmnFiles').then((m) => m.deleteAllDecisions());
    if (modelerRef.current) {
      try {
        clearRichGraph();
        clearCanvasDraft();
        // The requirements document (id registry, edited sections, cover fields) belongs to the diagram being cleared.
        clearReqdoc();
        // The forms follow the tasks of the diagram being cleared; the store mirrors the stored record.
        clearForms();
        useFormsStore.getState().reloadForms();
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
      exportFormsZip: handleExportFormsZip,
      requestReset: () => setIsResetModalOpen(true),
    });
  });
  useEffect(() => () => setCanvasActions(null), [setCanvasActions]);

  return (
    <div
      className="bpmn-root relative h-full w-full overflow-hidden"
      data-props-open={!propertiesPanelCollapsed}
      data-form-mode={formWorkspaceOpen ? 'true' : undefined}
      data-walk-mode={formWalkOpen ? 'true' : undefined}
      data-dmn-mode={dmnWorkspaceOpen ? 'true' : undefined}
    >
      {/* Full-bleed canvas: the dotted grid shows around every floating card */}
      <div className="canvas-area absolute inset-0 overflow-hidden">
        {/* The container for the BPMN canvas */}
        <div ref={containerRef} className="w-full h-full" />
        <input
          ref={fileInputRef}
          type="file"
          accept=".bpmn,.dmn,application/xml,text/xml"
          className="hidden"
          onChange={handleImportFile}
          aria-label={t('canvas.importFileLabel')}
        />

        <CanvasHint containerRef={containerRef} onImport={() => fileInputRef.current?.click()} />

        {/* Toasts and the issues card live in the canvas area, so they follow it when a sheet opens */}
        <NoticeSlots />

        {/* Import warnings, one section of the issues card */}
        {(bpmnImportWarnings.length > 0 || lossyLine) && (
          <Notice slot="issue" order={1} count={bpmnImportWarnings.length + (lossyLine ? 1 : 0)}>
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

        {/* Engine checks of the live canvas (Camunda 7 or 8), another section of the issues card */}
        <EngineIssues />

        {/* View pill: zoom, fit and tidy, bottom right next to the bpmn.io watermark */}
        <div
          data-testid="zoom-toolbar"
          role="toolbar"
          aria-label={t('canvas.viewControls')}
          className="view-cluster fl-pill round absolute bottom-[var(--edge)] z-[15] px-1.5"
          data-chrome="bottom"
        >
          <button
            onClick={handleZoomOut}
            className={VIEW_BUTTON}
            title={t('canvas.zoomOut')}
            aria-label={t('canvas.zoomOut')}
          >
            <Minus size={16} strokeWidth={1.75} />
          </button>

          <div className="view-cluster-zoom select-none">{Math.round(zoom * 100)}%</div>

          <button
            onClick={handleZoomIn}
            className={VIEW_BUTTON}
            title={t('canvas.zoomIn')}
            aria-label={t('canvas.zoomIn')}
          >
            <Plus size={16} strokeWidth={1.75} />
          </button>

          <div className="fl-sep" aria-hidden="true" />

          <button
            onClick={handleZoomFit}
            className={VIEW_BUTTON}
            title={t('canvas.fit')}
            aria-label={t('canvas.fit')}
          >
            <Maximize2 size={16} strokeWidth={1.75} />
          </button>

          <TidyLayoutButton className={VIEW_BUTTON} />
        </div>
      </div>

      {/* Official bpmn-js Properties Panel: a floating card on the right, scrollable inside; the top bar holds
          its toggle. Hidden, it is out of the a11y tree and the layout measures skip it. */}
      <div
        data-testid="properties-panel"
        data-chrome="right"
        className={`props-card fl-card absolute bottom-[var(--edge)] right-[var(--edge)] top-[var(--top)] z-20 w-[var(--right-w)] transition-[opacity,transform,visibility] duration-200 ease-out motion-reduce:transition-none ${
          propertiesPanelCollapsed ? 'invisible translate-x-4 opacity-0' : 'visible translate-x-0 opacity-100'
        }`}
      >
        <button
          type="button"
          className="fl-btn icon absolute right-2.5 top-[11px] z-20"
          onClick={togglePropertiesPanel}
          title={t('canvas.hidePropertiesPanel')}
          aria-label={t('canvas.closeProperties')}
        >
          <X size={16} strokeWidth={1.75} />
        </button>
        <FormsTabs />
        {/* The bpmn-js panel stays mounted under the other tabs: it is hidden, not removed. */}
        <div
          ref={propertiesPanelRef}
          className={`relative flex min-h-0 w-full flex-1 flex-col${formTab !== 'properties' ? ' hidden' : ''}`}
        />
        {formTab === 'properties' && <EngineHint />}
        {formTab === 'form' && (
          <div id="forms-tabpanel" role="tabpanel" aria-labelledby="forms-tab-form" className="flex min-h-0 flex-1 flex-col">
            <FormTab />
          </div>
        )}
        {formTab === 'decision' && (
          <div id="forms-tabpanel" role="tabpanel" aria-labelledby="forms-tab-decision" className="flex min-h-0 flex-1 flex-col">
            <DecisionTab />
          </div>
        )}
      </div>

      <FormsHost />
      <DmnHost />
      <ReqDocHost />
      <VideoHost />

      <ResetConfirmModal
        open={isResetModalOpen}
        onOpenChange={setIsResetModalOpen}
        decisionCount={dmnDecisionCount}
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
