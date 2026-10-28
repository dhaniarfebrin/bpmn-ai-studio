import { useEffect, useRef, useState, useCallback } from 'react';
import type { ChangeEvent } from 'react';
import BpmnModeler from 'bpmn-js/lib/Modeler';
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
// @ts-expect-error - untyped bpmn-js package
import * as BpmnJsPropertiesPanel from 'bpmn-js-properties-panel';
import '@bpmn-io/properties-panel/dist/assets/properties-panel.css';

import { emptyBpmnXML } from '@/lib/constants';
import { useAppStore } from '@/store/useAppStore';
import {
  clearCanvasDraft,
  onCanvasDraftCleared,
  saveCanvasDraftIfManual,
} from '@/lib/canvasDraftStorage';
import { BpmnImporterModule } from './BpmnImporterModule';
import { fitCanvas } from './canvasSync';
import { useBpmnModeler } from './BpmnModelerContext';
import { ResetConfirmModal } from '@/components/ResetConfirmModal';
import { recordDiagnostic } from '@/lib/diagnostics';
import { diagramFileName, getActiveDiagramId } from '@/lib/workspace';
import { svgToPng } from '@/lib/exportPng';
import { t, useT } from '@/i18n';

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  // Revoke after the click has been handled; immediate revoke breaks Safari.
  requestAnimationFrame(() => URL.revokeObjectURL(url));
}

export function BpmnCanvas() {
  // Re-render on locale change; the module-level t reads the same locale.
  useT();
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const modelerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const canvasRef = useRef<any>(null);
  const propertiesPanelRef = useRef<HTMLDivElement>(null);
  // Last XML written as a manual draft, with the RichGraph revision it belongs
  // to. pagehide flushes it synchronously because an in-flight saveXML promise
  // does not survive page teardown.
  const lastSavedDraftRef = useRef<{ xml: string; baseUpdatedAt: string } | null>(
    null
  );
  
  const [zoom, setZoom] = useState(1);
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  
  const { setModeler, importBpmnFile } = useBpmnModeler();
  const propertiesPanelCollapsed = useAppStore(
    (state) => state.propertiesPanelCollapsed
  );
  const clearRichGraph = useAppStore((state) => state.clearRichGraph);
  const bpmnImportWarnings = useAppStore((state) => state.bpmnImportWarnings);
  const setBpmnImportWarnings = useAppStore(
    (state) => state.setBpmnImportWarnings
  );
  const togglePropertiesPanel = useAppStore(
    (state) => state.togglePropertiesPanel
  );

  const updateZoomLevel = () => {
    if (canvasRef.current) {
      const currentZoom = canvasRef.current.zoom();
      setZoom(Math.round(currentZoom * 100) / 100);
    }
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !propertiesPanelRef.current) return;
    // Per-effect flag: a pending import from a destroyed modeler must stop.
    let cancelled = false;

    // 1. Initialize the Modeler with Properties Panel
    modelerRef.current = new BpmnModeler({
      container,
      propertiesPanel: {
        parent: propertiesPanelRef.current,
      },
      additionalModules: [
        BpmnJsPropertiesPanel.BpmnPropertiesPanelModule,
        BpmnJsPropertiesPanel.BpmnPropertiesProviderModule,
        BpmnImporterModule,
      ],
    });

    // 2. Store canvas reference
    canvasRef.current = modelerRef.current.get('canvas');
    const activeModeler = modelerRef.current;

    // 2.5. Wire modeler to context (for ChatWindow access)
    setModeler(activeModeler);

    // 2.7. Persist manual canvas edits; programmatic imports are filtered by
    // markProgrammaticCanvasXml so only user changes become drafts. Saves are
    // coalesced, not debounced: the first change serializes immediately and any
    // change during that save schedules one more pass.
    // Captured once: a diagram switch changes the active id before the page reloads.
    const draftDiagramId = getActiveDiagramId();
    let draftInFlight = false;
    let draftDirty = false;
    let draftDisposed = false;
    const saveDraft = async () => {
      if (draftInFlight || draftDisposed) {
        draftDirty = true;
        return;
      }
      draftInFlight = true;
      draftDirty = false;
      try {
        const graph = useAppStore.getState().richGraph;
        if (graph) {
          const { xml } = await activeModeler.saveXML({ format: true });
          if (xml && saveCanvasDraftIfManual(xml, graph.meta.updatedAt, draftDiagramId)) {
            lastSavedDraftRef.current = { xml, baseUpdatedAt: graph.meta.updatedAt };
          }
        }
      } catch {
        // Draft persistence is best-effort; the canvas stays usable.
      } finally {
        draftInFlight = false;
        if (draftDirty && !draftDisposed) void saveDraft();
      }
    };
    const flushDraft = () => {
      void saveDraft();
    };
    // Synchronous last-write flush: no promise, so it completes before teardown.
    // Skipped when the graph moved to a new revision (programmatic import), so a
    // pre-import canvas is never resurrected over a newer graph.
    const flushDraftOnPageHide = () => {
      const saved = lastSavedDraftRef.current;
      if (!saved) return;
      const graph = useAppStore.getState().richGraph;
      if (!graph || graph.meta.updatedAt !== saved.baseUpdatedAt) return;
      saveCanvasDraftIfManual(saved.xml, saved.baseUpdatedAt, draftDiagramId);
    };
    const onCommandStackChanged = () => {
      void saveDraft();
    };
    activeModeler.on('commandStack.changed', onCommandStackChanged);
    const unsubscribeDraftReset = onCanvasDraftCleared(() => {
      lastSavedDraftRef.current = null;
    });
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushDraft();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', flushDraftOnPageHide);

    // 2.6. Forward import warnings from the modeler to the store
    const onImportWarnings = ({ warnings }: { warnings: string[] }) => {
      setBpmnImportWarnings(warnings);
    };
    modelerRef.current.on('bpmn-import.warnings', onImportWarnings);

    // 3. Define the import function
    const importDiagram = async (xml: string) => {
      try {
        const { warnings } = await activeModeler.importXML(xml);
        if (cancelled) return;
        if (warnings.length) console.warn('BPMN Import Warnings:', warnings);
        activeModeler.get('importWarnings')?.setWarnings(warnings);

        // Auto-zoom to fit the diagram
        fitCanvas(activeModeler);
        updateZoomLevel();
      } catch (err: unknown) {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : String(err);
        console.error('Error rendering BPMN diagram:', message);
        recordDiagnostic('error', 'Diagram render failed', message);
        // A half-imported model leaves diagram-js in a state that can crash the
        // properties panel, so fall back to a clean canvas and surface the reason.
        try {
          await activeModeler.importXML(emptyBpmnXML);
          if (cancelled) return;
          fitCanvas(activeModeler);
          updateZoomLevel();
        } catch {
          /* keep whatever is on screen */
        }
        if (cancelled) return;
        setBpmnImportWarnings([t('canvas.renderFailed', { message })]);
      }
    };

    // 4. Handler for zoom changes
    const onZoomChange = () => {
      updateZoomLevel();
    };

    modelerRef.current.on('canvas.viewbox.changed', onZoomChange);

    // 5. Mouse wheel zoom listener
    const handleWheel = () => {
      requestAnimationFrame(() => {
        updateZoomLevel();
      });
    };

    container.addEventListener('wheel', handleWheel, {
      passive: true,
    });

    // 6. Load the initial diagram. The RichGraph in the store is the source of
    // truth; when a graph exists, useChatLogic owns the first import — importing
    // a placeholder here as well races diagram-js and leaves it with a missing
    // root element.
    // Defer one tick so a StrictMode remount cancels this run before it starts
    // importing into a modeler that is about to be destroyed.
    const initialImport = window.setTimeout(() => {
      if (!cancelled && !useAppStore.getState().richGraph) {
        void importDiagram(emptyBpmnXML);
      }
    }, 0);

    // 7. Cleanup
    return () => {
      cancelled = true;
      window.clearTimeout(initialImport);
      container.removeEventListener('wheel', handleWheel);
      activeModeler.off('canvas.viewbox.changed', onZoomChange);
      activeModeler.off('bpmn-import.warnings', onImportWarnings);
      activeModeler.off('commandStack.changed', onCommandStackChanged);
      unsubscribeDraftReset();
      draftDisposed = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', flushDraftOnPageHide);
      setModeler(null);
      activeModeler.destroy();
      if (modelerRef.current === activeModeler) modelerRef.current = null;
    };
  }, [setModeler, setBpmnImportWarnings]);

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
      fitCanvas(modelerRef.current);
      updateZoomLevel();
    }
  };

  const handleExportBpmn = async () => {
    if (!modelerRef.current) return;
    try {
      const { xml } = await modelerRef.current.saveXML({ format: true });
      downloadBlob(
        new Blob([xml ?? ''], { type: 'application/xml' }),
        diagramFileName('bpmn')
      );
    } catch (err: unknown) {
      console.error('Failed to export BPMN:', err);
      recordDiagnostic(
        'error',
        'BPMN export failed',
        err instanceof Error ? err.message : String(err),
      );
    }
  };

  const handleExportSvg = async () => {
    if (!modelerRef.current) return;
    try {
      const { svg } = await modelerRef.current.saveSVG({ format: true });
      downloadBlob(
        new Blob([svg ?? ''], { type: 'image/svg+xml' }),
        diagramFileName('svg')
      );
    } catch (err: unknown) {
      console.error('Failed to export SVG:', err);
    }
  };

  const handleExportPng = async () => {
    if (!modelerRef.current) return;
    try {
      const { svg } = await modelerRef.current.saveSVG({ format: true });
      downloadBlob(await svgToPng(svg ?? ''), diagramFileName('png'));
    } catch (err: unknown) {
      console.error('Failed to export PNG:', err);
      recordDiagnostic(
        'error',
        'PNG export failed',
        err instanceof Error ? err.message : String(err),
      );
    }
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
        lastSavedDraftRef.current = null;
        await modelerRef.current.importXML(emptyBpmnXML);
        modelerRef.current.get('importWarnings')?.clear();
        fitCanvas(modelerRef.current);
        updateZoomLevel();
      } catch (err) {
        console.error('Failed to reset diagram:', err);
      }
    }
  }, [clearRichGraph]);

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

        {/* Import warnings */}
        {bpmnImportWarnings.length > 0 && (
          <div className="absolute top-3 left-3 right-3 z-10 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 shadow-sm">
            <div className="flex-1 space-y-0.5">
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
              onClick={() => setBpmnImportWarnings([])}
              className="shrink-0 rounded px-1.5 leading-5 hover:bg-amber-100"
              aria-label={t('canvas.dismissWarnings')}
            >
              &times;
            </button>
          </div>
        )}

        {/* Zoom Controls Toolbar */}
        <div className="absolute top-1/2 -translate-y-1/2 right-12 flex flex-col gap-2 bg-white rounded-lg shadow-lg border border-slate-200 p-2 z-10">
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

          <div className="w-full h-px bg-slate-200 my-1"></div>

          <button
            onClick={() => fileInputRef.current?.click()}
            className="p-2.5 hover:bg-slate-100 rounded-md transition-colors flex items-center justify-center text-slate-600 hover:text-slate-900"
            title={t('canvas.import')}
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
            className="p-2.5 hover:bg-red-50 rounded-md transition-colors flex items-center justify-center text-slate-600 hover:text-red-600"
            title={t('canvas.reset')}
          >
            <RotateCcw className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Official bpmn-js Properties Panel - Collapsible */}
      <div
        className={`
          relative border-l border-slate-200 overflow-hidden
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
          className="w-80 h-full bg-white overflow-y-auto"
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
    </div>
  );
}
