import { useRef, useState, useCallback, useEffect } from 'react';
import type { ChangeEvent } from 'react';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  ChevronRight,
  RotateCcw,
  Download,
  FileImage,
  ImageDown,
  Upload,
} from 'lucide-react';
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
import { EngineTarget } from './EngineTarget';
import { Notice } from '@/components/notices';
import { useModelerLifecycle } from './useModelerLifecycle';
import { t, useT } from '@/i18n';

// Matches the width transition of the properties panel below (duration-300).
const PANEL_SLIDE_MS = 320;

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

  const { importBpmnFile, ensureModelerTarget, syncPlaceholders } = useBpmnModeler();
  const propertiesPanelCollapsed = useAppStore(
    (state) => state.propertiesPanelCollapsed
  );
  const clearRichGraph = useAppStore((state) => state.clearRichGraph);
  const assistantBusy = useAppStore((state) => state.assistantBusy);
  const bpmnImportWarnings = useAppStore((state) => state.bpmnImportWarnings);
  const engineLossy = useAppStore((state) => state.engineLossy);
  const markEngineLossySeen = useAppStore((state) => state.markEngineLossySeen);
  const resetEngineLossy = useAppStore((state) => state.resetEngineLossy);
  const diagramTarget = useAppStore((state) => state.richGraph?.target);
  const setBpmnImportWarnings = useAppStore(
    (state) => state.setBpmnImportWarnings
  );
  const togglePropertiesPanel = useAppStore(
    (state) => state.togglePropertiesPanel
  );

  // The canvas area changes width when the properties panel slides in or out: once the slide ends,
  // re-measure, and fit again only if an element ended up under the floating chrome; a zoom the user
  // chose is kept otherwise.
  const lastPanelState = useRef(propertiesPanelCollapsed);
  useEffect(() => {
    if (lastPanelState.current === propertiesPanelCollapsed) return;
    lastPanelState.current = propertiesPanelCollapsed;
    const timer = window.setTimeout(() => {
      if (!modelerRef.current || !canvasRef.current) return;
      canvasRef.current.resized();
      refitIfCovered(modelerRef.current);
      updateZoomLevel();
    }, PANEL_SLIDE_MS);
    return () => window.clearTimeout(timer);
  }, [propertiesPanelCollapsed, canvasRef, modelerRef, updateZoomLevel]);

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

  return (
    <div className="relative h-full w-full flex overflow-hidden">
      {/* Main Canvas Area */}
      <div className="flex-1 relative bg-slate-50 bg-dot-pattern overflow-hidden">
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

        <EngineTarget />

        {/* Import warnings, in the notice stack under the engine card */}
        {(bpmnImportWarnings.length > 0 || lossyLine) && (
          <Notice order={3}>
            <div
              className="flex w-full items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 shadow-sm"
              data-testid="import-banner"
            >
              <div className="flex-1 space-y-0.5">
                {lossyLine && (
                  <div className="font-medium" data-testid="engine-lossy-warning">
                    {lossyLine}
                  </div>
                )}
                {bpmnImportWarnings.slice(0, 3).map((warning, index) => (
                  <div key={index} className="truncate">
                    {warning}
                  </div>
                ))}
                {bpmnImportWarnings.length > 3 && (
                  <div className="text-amber-800">
                    {t('canvas.moreWarnings', { n: bpmnImportWarnings.length - 3 })}
                  </div>
                )}
              </div>
              <button
                onClick={dismissBanner}
                className="shrink-0 rounded px-1.5 leading-5 hover:bg-amber-100"
                aria-label={t('canvas.dismissWarnings')}
              >
                &times;
              </button>
            </div>
          </Notice>
        )}

        {/* Zoom Controls Toolbar */}
        <div data-testid="zoom-toolbar" className="absolute top-1/2 -translate-y-1/2 right-12 flex flex-col gap-2 bg-white rounded-lg shadow-lg border border-slate-200 p-2 z-10">
          <button
            onClick={handleZoomIn}
            className="p-2.5 hover:bg-slate-100 rounded-md transition-colors flex items-center justify-center text-slate-600 hover:text-slate-900"
            title={t('canvas.zoomIn')}
          >
            <ZoomIn className="w-5 h-5" />
          </button>

          <div className="flex items-center justify-center text-xs font-medium text-slate-600 px-2 py-1 border-t border-b border-slate-200 bg-slate-50 rounded">
            {Math.round(zoom * 100)}%
          </div>

          <button
            onClick={handleZoomOut}
            className="p-2.5 hover:bg-slate-100 rounded-md transition-colors flex items-center justify-center text-slate-600 hover:text-slate-900"
            title={t('canvas.zoomOut')}
          >
            <ZoomOut className="w-5 h-5" />
          </button>

          <button
            onClick={handleZoomFit}
            className="p-2.5 hover:bg-slate-100 rounded-md transition-colors flex items-center justify-center text-slate-600 hover:text-slate-900 border-t border-slate-200"
            title={t('canvas.fit')}
          >
            <Maximize2 className="w-5 h-5" />
          </button>

          <TidyLayoutButton />

          <div className="w-full h-px bg-slate-200 my-1"></div>

          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={assistantBusy}
            className="p-2.5 hover:bg-slate-100 rounded-md transition-colors flex items-center justify-center text-slate-600 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
            title={assistantBusy ? t('canvas.lockedWhileBusy') : t('canvas.import')}
            aria-label={t('canvas.import')}
          >
            <Upload className="w-5 h-5" />
          </button>

          <button
            onClick={handleExportBpmn}
            className="p-2.5 hover:bg-slate-100 rounded-md transition-colors flex items-center justify-center text-slate-600 hover:text-slate-900"
            title={t('canvas.exportBpmn')}
            aria-label={t('canvas.exportBpmn')}
          >
            <Download className="w-5 h-5" />
          </button>

          <button
            onClick={handleExportSvg}
            className="p-2.5 hover:bg-slate-100 rounded-md transition-colors flex items-center justify-center text-slate-600 hover:text-slate-900"
            title={t('canvas.exportSvg')}
            aria-label={t('canvas.exportSvg')}
          >
            <FileImage className="w-5 h-5" />
          </button>

          <button
            onClick={handleExportPng}
            className="p-2.5 hover:bg-slate-100 rounded-md transition-colors flex items-center justify-center text-slate-600 hover:text-slate-900"
            title={t('canvas.exportPng')}
            aria-label={t('canvas.exportPng')}
          >
            <ImageDown className="w-5 h-5" />
          </button>

          <div className="w-full h-px bg-slate-200 my-1"></div>

          <button
            onClick={() => setIsResetModalOpen(true)}
            disabled={assistantBusy}
            className="p-2.5 hover:bg-red-50 rounded-md transition-colors flex items-center justify-center text-slate-600 hover:text-red-600 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-slate-600"
            title={assistantBusy ? t('canvas.lockedWhileBusy') : t('canvas.reset')}
            aria-label={t('canvas.reset')}
          >
            <RotateCcw className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Official bpmn-js Properties Panel - Collapsible. The top strip belongs to the floating header. */}
      <div
        className={`
          relative flex flex-col bg-white pt-14 border-l border-slate-200 overflow-hidden
          transition-all duration-300 ease-in-out
          ${
            propertiesPanelCollapsed
              ? 'w-0 opacity-0 translate-x-full'
              : 'w-80 opacity-100 translate-x-0'
          }
        `}
      >
        <div
          ref={propertiesPanelRef}
          className="w-80 min-h-0 flex-1 bg-white overflow-y-auto"
        />
      </div>

      {/* Toggle Button - Always visible */}
      <button
        onClick={togglePropertiesPanel}
        className={`
          absolute top-1/2 -translate-y-1/2
          w-8 h-16 bg-white border border-slate-200 rounded-l-lg
          hover:bg-slate-50 transition-colors
          flex items-center justify-center
          text-slate-600 hover:text-slate-900
          shadow-md z-20
          ${propertiesPanelCollapsed ? 'right-0' : 'right-80'}
        `}
        title={
          propertiesPanelCollapsed ? t('canvas.showProperties') : t('canvas.hideProperties')
        }
        aria-label={
          propertiesPanelCollapsed
            ? t('canvas.showPropertiesPanel')
            : t('canvas.hidePropertiesPanel')
        }
      >
        <ChevronRight
          className={`w-4 h-4 transition-transform duration-300 ${
            propertiesPanelCollapsed ? 'rotate-0' : '-rotate-180'
          }`}
        />
      </button>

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
