import { useCallback, useEffect, useRef, useState } from 'react';
import BpmnModeler from 'bpmn-js/lib/Modeler';
import { moddleExtensionsFor, type ExecutionTarget } from '@/lib/bpmnModdle';
import { emptyBpmnXML } from '@/lib/constants';
import { graphTarget } from '@/lib/graphTarget';
import { useAppStore } from '@/store/useAppStore';
import type { DraftModeler } from './useCanvasDraft';
import { BpmnImporterModule } from './BpmnImporterModule';
import { OutlineOffsetModule } from './OutlineOffsetModule';
import { engineModules } from './engineModules';
import { panelConfig } from './panelConfig';
import type { AttachReadiness } from './useEngineReadiness';
import { fitCanvas } from './canvasSync';
import { useBpmnModeler } from './BpmnModelerContext';
import { recordDiagnostic } from '@/lib/diagnostics';
import { t } from '@/i18n';

// Draft hook callback: attaches draft persistence to a fresh modeler, returns its teardown.
type AttachDraft = (modeler: DraftModeler) => () => void;

export function useModelerLifecycle(attachDraft: AttachDraft, attachReadiness: AttachReadiness) {
  const containerRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const modelerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const canvasRef = useRef<any>(null);
  const propertiesPanelRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);

  const { setModeler, setModelerRetargeter } = useBpmnModeler();
  const setBpmnImportWarnings = useAppStore(
    (state) => state.setBpmnImportWarnings
  );

  const updateZoomLevel = useCallback(() => {
    if (canvasRef.current) {
      const currentZoom = canvasRef.current.zoom();
      setZoom(Math.round(currentZoom * 100) / 100);
    }
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !propertiesPanelRef.current) return;
    const panelParent = propertiesPanelRef.current;

    // One modeler per execution target: its moddle must know the target's extension package, or
    // copying an element that carries engine extensions throws. A session is one modeler with
    // its listeners; a target change replaces the whole session.
    const startSession = (target: ExecutionTarget, loadPlaceholder: boolean) => {
      // Per-session flag: a pending import from a destroyed modeler must stop.
      let cancelled = false;

      // 1. Initialize the Modeler with Properties Panel
      modelerRef.current = new BpmnModeler({
        container,
        propertiesPanel: {
          parent: panelParent,
          // Open groups, engine tooltips and field help follow the target; the other groups start folded.
          ...panelConfig(target),
        },
        // The panel and the modeling behaviors follow the target: Camunda 7 and 8 add their own
        // property groups and clean-ups, plain BPMN keeps the standard provider only.
        additionalModules: [...engineModules(target), BpmnImporterModule, OutlineOffsetModule],
        moddleExtensions: moddleExtensionsFor(target),
      });

      // 2. Store canvas reference
      canvasRef.current = modelerRef.current.get('canvas');
      const activeModeler = modelerRef.current;

      // 2.5. Wire modeler to context (for ChatWindow access)
      setModeler(activeModeler);

      // 2.7. Persist manual canvas edits (see useCanvasDraft).
      const detachDraft = attachDraft(activeModeler);

      // 2.75. Keep the engine readiness (placeholders, checks) of the live canvas in the store.
      const detachReadiness = attachReadiness(activeModeler, target);

      // 2.6. Forward import warnings from the modeler to the store
      const onImportWarnings = ({ warnings }: { warnings: string[] }) => {
        setBpmnImportWarnings(warnings);
      };
      modelerRef.current.on('bpmn-import.warnings', onImportWarnings);

      // 2.8. The id of a process is the key an engine deploys it under: allowed to change in the
      // panel, with a warning. Plain BPMN has no deploy key, so it stays quiet there.
      const onProcessIdEdit = (event: { context?: { properties?: object; moddleElement?: { $type?: string }; element?: { type?: string } } }) => {
        const { context } = event;
        const type = context?.moddleElement?.$type ?? context?.element?.type;
        if (type !== 'bpmn:Process' || !context?.properties || !('id' in context.properties)) return;
        const { bpmnImportWarnings, setBpmnImportWarnings: warn } = useAppStore.getState();
        const message = t('target.idChanged');
        if (!bpmnImportWarnings.includes(message)) warn([...bpmnImportWarnings, message]);
      };
      if (target !== 'none') {
        modelerRef.current.on('commandStack.element.updateModdleProperties.postExecuted', onProcessIdEdit);
        modelerRef.current.on('commandStack.element.updateProperties.postExecuted', onProcessIdEdit);
      }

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
      // root element. A session started by a target switch loads nothing: its
      // caller imports the new diagram right after.
      // Defer one tick so a StrictMode remount cancels this run before it starts
      // importing into a modeler that is about to be destroyed.
      const initialImport = loadPlaceholder
        ? window.setTimeout(() => {
            if (!cancelled && !useAppStore.getState().richGraph) {
              void importDiagram(emptyBpmnXML);
            }
          }, 0)
        : undefined;

      // 7. Cleanup. Order matches the original single effect: draft teardown sits
      // between the warnings listener and setModeler(null)/destroy.
      const dispose = () => {
        cancelled = true;
        window.clearTimeout(initialImport);
        container.removeEventListener('wheel', handleWheel);
        activeModeler.off('canvas.viewbox.changed', onZoomChange);
        activeModeler.off('bpmn-import.warnings', onImportWarnings);
        activeModeler.off('commandStack.element.updateModdleProperties.postExecuted', onProcessIdEdit);
        activeModeler.off('commandStack.element.updateProperties.postExecuted', onProcessIdEdit);
        detachDraft();
        detachReadiness();
        setModeler(null);
        activeModeler.destroy();
        if (modelerRef.current === activeModeler) modelerRef.current = null;
      };
      return { target, dispose };
    };

    // The graph persisted for this page's diagram decides the target at creation.
    let session = startSession(graphTarget(useAppStore.getState().richGraph), true);
    setModelerRetargeter((target) => {
      if (session.target === target) return null;
      const previous = session.target;
      session.dispose();
      session = startSession(target, false);
      return previous;
    });

    return () => {
      setModelerRetargeter(null);
      session.dispose();
    };
  }, [setModeler, setModelerRetargeter, setBpmnImportWarnings, attachDraft, attachReadiness, updateZoomLevel]);

  return {
    containerRef,
    propertiesPanelRef,
    modelerRef,
    canvasRef,
    zoom,
    updateZoomLevel,
  };
}
