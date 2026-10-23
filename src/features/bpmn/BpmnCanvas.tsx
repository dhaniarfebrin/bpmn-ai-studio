import { useEffect, useRef, useState, useCallback } from 'react';
import BpmnModeler from 'bpmn-js/lib/Modeler';
import { ZoomIn, ZoomOut, Maximize2, ChevronRight, RotateCcw } from 'lucide-react';
// @ts-expect-error - untyped bpmn-js package
import * as BpmnJsPropertiesPanel from 'bpmn-js-properties-panel';
import '@bpmn-io/properties-panel/dist/assets/properties-panel.css';

import { emptyBpmnXML } from '@/lib/constants';
import { useAppStore } from '@/store/useAppStore';
import { BpmnImporterModule } from './BpmnImporterModule';
import { useBpmnModeler } from './BpmnModelerContext';
import { ResetConfirmModal } from '@/components/ResetConfirmModal';

const LOCAL_STORAGE_KEY = 'bpmn-ai-saved-diagram';

export function BpmnCanvas() {
  const containerRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const modelerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const canvasRef = useRef<any>(null);
  const propertiesPanelRef = useRef<HTMLDivElement>(null);
  const saveTimeoutRef = useRef<number | null>(null);
  // True while a diagram import + routing pass runs; autosave waits for it.
  const isApplyingDiagramRef = useRef(false);
  
  const [zoom, setZoom] = useState(1);
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  
  const { setModeler } = useBpmnModeler();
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
    if (!containerRef.current || !propertiesPanelRef.current) return;

    // 1. Initialize the Modeler with Properties Panel
    modelerRef.current = new BpmnModeler({
      container: containerRef.current,
      keyboard: { bindTo: document },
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

    // 2.5. Wire modeler to context (for ChatWindow access)
    setModeler(modelerRef.current);

    // 2.6. Forward import warnings from the modeler to the store
    const onImportWarnings = ({ warnings }: { warnings: string[] }) => {
      setBpmnImportWarnings(warnings);
    };
    modelerRef.current.on('bpmn-import.warnings', onImportWarnings);

    // 3. Define the import function
    const importDiagram = async (xml: string) => {
      try {
        const { warnings } = await modelerRef.current.importXML(xml);
        if (warnings.length) console.warn('BPMN Import Warnings:', warnings);
        modelerRef.current.get('importWarnings')?.setWarnings(warnings);

        // Auto-zoom to fit the diagram
        canvasRef.current.zoom('fit-viewport', 'auto');
        updateZoomLevel();
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.error('Error rendering BPMN diagram:', message);
        // A half-imported model leaves diagram-js in a state that can crash the
        // properties panel, so fall back to a clean canvas and surface the reason.
        try {
          await modelerRef.current.importXML(emptyBpmnXML);
          canvasRef.current.zoom('fit-viewport', 'auto');
          updateZoomLevel();
        } catch {
          /* keep whatever is on screen */
        }
        setBpmnImportWarnings([`Diagram could not be rendered: ${message}`]);
      }
    };

    // 4. Set up Auto-Save listener (debounced)
    const saveDiagram = async () => {
      try {
        if (!modelerRef.current) return;
        const { xml } = await modelerRef.current.saveXML({ format: true });
        if (xml) {
          localStorage.setItem(LOCAL_STORAGE_KEY, xml);
        }
      } catch (err) {
        console.error('Failed to auto-save diagram to localStorage:', err);
      }
    };

    const cancelPendingSave = () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
    };

    const handleCommandStackChanged = () => {
      if (isApplyingDiagramRef.current) return;
      cancelPendingSave();
      saveTimeoutRef.current = window.setTimeout(() => {
        void saveDiagram();
      }, 1000);
    };

    modelerRef.current.on('commandStack.changed', handleCommandStackChanged);

    // 4.5. Import + routing window owned by renderToModeler: mute autosave while
    // the diagram is being applied, then persist the final XML exactly once.
    modelerRef.current.__applyGuard = {
      begin: () => {
        isApplyingDiagramRef.current = true;
        cancelPendingSave();
      },
      end: (save = true) => {
        isApplyingDiagramRef.current = false;
        cancelPendingSave();
        if (save) void saveDiagram();
      },
    };

    // 5. Handler for zoom changes
    const onZoomChange = () => {
      updateZoomLevel();
    };

    modelerRef.current.on('canvas.zoom', onZoomChange);

    // 6. Mouse wheel zoom listener
    const handleWheel = () => {
      requestAnimationFrame(() => {
        updateZoomLevel();
      });
    };

    containerRef.current.addEventListener('wheel', handleWheel, {
      passive: true,
    });

    // 7. Load the initial diagram (from localStorage or default)
    // The RichGraph in the store is the source of truth; a saved XML is only a
    // fallback for sessions with no graph. When a graph exists, useChatLogic owns
    // the first import — importing a placeholder here as well races diagram-js
    // and leaves it with a missing root element.
    const storedGraph = useAppStore.getState().richGraph;
    if (!storedGraph) {
      const savedXml = localStorage.getItem(LOCAL_STORAGE_KEY);
      importDiagram(savedXml || emptyBpmnXML);
    }

    // 8. Cleanup
    return () => {
      isApplyingDiagramRef.current = false;
      window.clearTimeout(saveTimeoutRef.current ?? undefined);
      if (containerRef.current) {
        containerRef.current.removeEventListener('wheel', handleWheel);
      }
      if (modelerRef.current) {
        modelerRef.current.off('commandStack.changed', handleCommandStackChanged);
        modelerRef.current.off('canvas.zoom', onZoomChange);
        modelerRef.current.off('bpmn-import.warnings', onImportWarnings);
        modelerRef.current.__applyGuard = null;
        setModeler(null);
        modelerRef.current.destroy();
        modelerRef.current = null;
      }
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
    if (canvasRef.current) {
      canvasRef.current.zoom('fit-viewport', 'auto');
      updateZoomLevel();
    }
  };

  const handleResetDiagram = useCallback(async () => {
    if (modelerRef.current) {
      try {
        localStorage.removeItem(LOCAL_STORAGE_KEY);
        clearRichGraph();
        await modelerRef.current.importXML(emptyBpmnXML);
        modelerRef.current.get('importWarnings')?.clear();
        if (canvasRef.current) {
          canvasRef.current.zoom('fit-viewport', 'auto');
          updateZoomLevel();
        }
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
                  +{bpmnImportWarnings.length - 3} more
                </div>
              )}
            </div>
            <button
              onClick={() => setBpmnImportWarnings([])}
              className="shrink-0 rounded px-1.5 leading-5 hover:bg-amber-100"
              aria-label="Dismiss import warnings"
            >
              &times;
            </button>
          </div>
        )}

        {/* Zoom Controls Toolbar */}
        <div className="absolute bottom-6 right-6 flex flex-col gap-2 bg-white rounded-lg shadow-lg border border-slate-200 p-2 z-10">
          <button
            onClick={handleZoomIn}
            className="p-2.5 hover:bg-slate-100 rounded-md transition-colors flex items-center justify-center text-slate-600 hover:text-slate-900"
            title="Zoom In"
          >
            <ZoomIn className="w-5 h-5" />
          </button>

          <div className="flex items-center justify-center text-xs font-medium text-slate-600 px-2 py-1 border-t border-b border-slate-200 bg-slate-50 rounded">
            {Math.round(zoom * 100)}%
          </div>

          <button
            onClick={handleZoomOut}
            className="p-2.5 hover:bg-slate-100 rounded-md transition-colors flex items-center justify-center text-slate-600 hover:text-slate-900"
            title="Zoom Out"
          >
            <ZoomOut className="w-5 h-5" />
          </button>

          <button
            onClick={handleZoomFit}
            className="p-2.5 hover:bg-slate-100 rounded-md transition-colors flex items-center justify-center text-slate-600 hover:text-slate-900 border-t border-slate-200"
            title="Fit to Screen"
          >
            <Maximize2 className="w-5 h-5" />
          </button>

          <div className="w-full h-px bg-slate-200 my-1"></div>

          <button
            onClick={() => setIsResetModalOpen(true)}
            className="p-2.5 hover:bg-red-50 rounded-md transition-colors flex items-center justify-center text-slate-600 hover:text-red-600"
            title="Reset Diagram"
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
        title={propertiesPanelCollapsed ? 'Show Properties' : 'Hide Properties'}
        aria-label={
          propertiesPanelCollapsed ? 'Show Properties Panel' : 'Hide Properties Panel'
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
