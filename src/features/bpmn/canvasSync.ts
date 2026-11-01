import { useAppStore } from '@/store/useAppStore';
import { graphToXml } from '@/lib/graphToXml';
import { decorate } from '@/lib/bpmnDecorate';
import { reportEngineLossy } from '@/lib/engineLossy';
import { validateBpmnXml } from '@/lib/bpmnValidate';
import type { ModdleLike } from '@/lib/bpmnValidate';
import { autoLayoutXml } from '@/lib/autoLayout';
import { validateLayoutXml } from '@/lib/layoutValidate';
import type { LayoutValidation } from '@/lib/layoutValidate';
import { richGraphToRenderGraph } from '@/lib/richGraphToRender';
import { normalizeRichGraph } from '@/lib/richGraphNormalize';
import { validateGraphSemantics } from '@/lib/semanticValidate';
import type { RichGraph } from '@/lib/richGraphSchema';
import { recordDiagnostic } from '@/lib/diagnostics';
import { collapseRepeats, friendlyIssue, friendlyNormalizeWarning } from '@/lib/friendlyMessages';
import { t } from '@/i18n';
import { markProgrammaticCanvasXml, runProgrammaticRender } from '@/lib/canvasDraftStorage';
import { CANVAS_INSETS, READABLE_MIN_SCALE, fitViewbox } from '@/lib/fitViewport';
import type { Box, Insets } from '@/lib/fitViewport';

// bpmn-moddle parse messages mean the XML cannot be imported at all. Every other
// validator message is advisory, so the import must still be attempted.
const PARSE_ERROR_RE = /unparsable|failed to parse|line:\s*\d+/i;

// A boundary event reports the task it sits on as its host.
type Endpoint = { id?: string; host?: { id?: string } };
type ConnectionElement = {
  id: string;
  waypoints: unknown[];
  di?: { waypoint?: unknown };
  source?: Endpoint;
  target?: Endpoint;
};
type ElementRegistryLike = { getAll: () => unknown[] };
type ModelingLike = { layoutConnection: (connection: ConnectionElement) => void };
type CommandStackLike = { clear: () => void };

export type ModelerLike = {
  importXML: (xml: string) => Promise<unknown>;
  saveXML: (opts?: { format?: boolean }) => Promise<{ xml?: string }>;
  get: (name: string) => unknown;
};

// Serializes the live canvas; a failed save must not block the chat flow.
export async function readXml(modeler: unknown): Promise<string | null> {
  try {
    const { xml } = await (modeler as ModelerLike).saveXML({ format: true });
    return xml ?? null;
  } catch {
    return null;
  }
}

// bpmn-js service locator is untyped; each call names the shape it expects.
function service<T>(modeler: ModelerLike, name: string): T {
  return modeler.get(name) as T;
}

function isConnection(el: unknown): el is ConnectionElement {
  return (
    typeof el === 'object' &&
    el !== null &&
    'waypoints' in el &&
    Array.isArray(el.waypoints) &&
    'id' in el &&
    typeof el.id === 'string'
  );
}

// Routes the connections bpmn-js should lay out. Auto-layout output already carries waypoints,
// so those connections are skipped; `all` routes every one (the grid fallback writes a static
// route per edge that only keeps the XML valid).
export function layoutConnections(modeler: ModelerLike, { all = false }: { all?: boolean } = {}): void {
  const connections = service<ElementRegistryLike>(modeler, 'elementRegistry')
    .getAll()
    .filter(isConnection)
    .sort((a, b) => a.id.localeCompare(b.id));
  if (connections.length === 0) return;

  const modeling = service<ModelingLike>(modeler, 'modeling');
  for (const connection of connections) {
    // Without edge waypoints the importer invents a mid-to-mid route; those connections
    // need real routing.
    const diWaypoints = connection.di?.waypoint;
    if (!all && Array.isArray(diWaypoints) && diWaypoints.length >= 2) continue;
    try {
      modeling.layoutConnection(connection);
    } catch {
      // A single unroutable connection must not abort the rest.
    }
  }
  service<CommandStackLike>(modeler, 'commandStack').clear();
}

export type ShapePosition = { x: number; y: number };
type LayoutShape = { id?: string; type?: string; x?: number; y?: number; parent?: { type?: string } };

export function captureCanvasPositions(modeler: unknown): Map<string, ShapePosition> {
  const positions = new Map<string, ShapePosition>();
  try {
    const registry = (
      modeler as { get: (name: string) => { getAll: () => unknown[] } }
    ).get('elementRegistry');
    for (const raw of registry.getAll()) {
      const shape = raw as LayoutShape;
      if (!shape.id || shape.type === 'label' || shape.type === 'bpmn:BoundaryEvent') continue;
      if (shape.type === 'bpmn:Lane' || shape.type === 'bpmn:Participant') continue;
      if (shape.type === 'bpmn:SubProcess' || shape.type === 'bpmn:Transaction' || shape.type === 'bpmn:AdHocSubProcess') continue;
      if (typeof shape.x !== 'number' || typeof shape.y !== 'number') continue;
      positions.set(shape.id, { x: shape.x, y: shape.y });
    }
  } catch {
    return new Map();
  }
  return positions;
}

// Puts shapes back where they were. Connections are routed again only when they are stale: a shape
// they touch went back to another place, or `changedIds` (what the edit created or reconnected) names
// them or a shape they touch. Any other connection keeps the route it was drawn with.
export function restoreCanvasPositions(
  modeler: unknown,
  positions: Map<string, ShapePosition>,
  changedIds: ReadonlySet<string> = new Set(),
): void {
  if (positions.size === 0) return;
  try {
    const m = modeler as {
      get: (name: string) => unknown;
    };
    const registry = m.get('elementRegistry') as {
      get: (id: string) => LayoutShape | undefined;
      getAll: () => unknown[];
    };
    const modeling = m.get('modeling') as {
      moveElements: (elements: unknown[], delta: { x: number; y: number }) => void;
      layoutConnection: (connection: unknown) => void;
    };
    const moved = new Set<string>();
    for (const [id, saved] of positions) {
      const shape = registry.get(id);
      if (!shape || typeof shape.x !== 'number' || typeof shape.y !== 'number') continue;
      const dx = saved.x - shape.x;
      const dy = saved.y - shape.y;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      modeling.moveElements([shape], { x: dx, y: dy });
      moved.add(id);
    }
    const touched = (id?: string) => id !== undefined && (moved.has(id) || changedIds.has(id));
    const stale = (connection: ConnectionElement) =>
      touched(connection.id) ||
      [connection.source, connection.target].some((end) => touched(end?.id) || touched(end?.host?.id));
    for (const raw of registry.getAll()) {
      if (!isConnection(raw) || !stale(raw)) continue;
      try {
        modeling.layoutConnection(raw);
      } catch {
        // One unroutable edge must not block the restore.
      }
    }
    fitCanvas(m);
  } catch {
    // Position restore is best-effort; the graph itself is already valid.
  }
}

// After a render the diagram never shrinks below a readable zoom; the Fit button passes 0 to see everything.
export function fitCanvas(modeler: unknown, minScale = READABLE_MIN_SCALE): void {
  const canvas = service<{
    viewbox: {
      (): { inner: Box; outer: { width: number; height: number } };
      (box: Box): void;
    };
    getContainer?: () => Element;
  }>(modeler as ModelerLike, 'canvas');
  const { inner, outer } = canvas.viewbox();
  const box = fitViewbox(inner, outer, measureInsets(canvas.getContainer?.()), 1, minScale);
  if (box) canvas.viewbox(box);
}

// The canvas is full-bleed and the app's chrome floats over it as cards (`data-chrome`: left = the Assistant
// and the minimized pill, right = the properties card, top = the top bar's pills and the issues popover,
// bottom = the view pill and the snackbars), plus the bpmn-js palette and the watermark. A fit keeps the
// diagram clear of whatever is showing now; CANVAS_INSETS is the floor.
const FIT_GAP = 16;
const isShown = (el: Element) => {
  const style = getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none';
};

export function measureInsets(container: Element | undefined): Insets {
  const area = container?.getBoundingClientRect();
  if (!container || !area || !(area.width > 0) || !(area.height > 0)) return CANVAS_INSETS;
  const insets = { top: 0, right: 0, bottom: 0, left: 0 };
  const take = (el: Element, side: keyof Insets) => {
    if (!isShown(el)) return;
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return;
    const reach =
      side === 'left' ? r.right - area.left : side === 'right' ? area.right - r.left : side === 'top' ? r.bottom - area.top : area.bottom - r.top;
    insets[side] = Math.max(insets[side], reach + FIT_GAP);
  };
  document.querySelectorAll('[data-chrome]').forEach((el) => take(el, el.getAttribute('data-chrome') as keyof Insets));
  document.querySelectorAll('.djs-palette').forEach((el) => take(el, 'left'));
  document.querySelectorAll('.bjs-powered-by').forEach((el) => take(el, 'bottom'));
  return {
    top: Math.max(insets.top, CANVAS_INSETS.top),
    right: Math.max(insets.right, CANVAS_INSETS.right),
    bottom: Math.max(insets.bottom, CANVAS_INSETS.bottom),
    left: Math.max(insets.left, CANVAS_INSETS.left),
  };
}

// Chrome that floats over the canvas: the cards (`data-chrome`), the palette, the watermark and the toasts.
const CHROME_SELECTORS = [
  '[data-chrome]',
  '.djs-palette',
  '.bjs-powered-by',
  '[data-testid="notice-stack"] > *',
];
// Pools and lanes fill the whole drawing area, so they are not "an element under the chrome".
const CONTAINER_TYPES = new Set(['bpmn:Participant', 'bpmn:Lane', 'bpmn:Process', 'bpmn:Collaboration']);

const overlaps = (a: DOMRect, b: DOMRect) =>
  a.width > 0 && a.height > 0 && b.width > 0 && b.height > 0 &&
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

// Whether any element of the diagram (pools and lanes aside) lies under a piece of chrome right now.
function isCovered(m: ModelerLike): boolean {
  const canvas = service<{ getGraphics: (element: unknown) => Element | undefined }>(m, 'canvas');
  const chrome = CHROME_SELECTORS.flatMap((selector) =>
    [...document.querySelectorAll(selector)].filter(isShown).map((el) => el.getBoundingClientRect()),
  ).filter((rect) => rect.width > 0 && rect.height > 0);
  return (service<{ getAll: () => { type?: string }[] }>(m, 'elementRegistry'))
    .getAll()
    .filter((element) => element.type !== undefined && !CONTAINER_TYPES.has(element.type))
    .some((element) => {
      const gfx = canvas.getGraphics(element);
      const rect = (gfx?.querySelector('.djs-visual') ?? gfx)?.getBoundingClientRect();
      return !!rect && chrome.some((box) => overlaps(rect, box));
    });
}

// After the canvas area changed size: fit again only when something of the diagram now lies under
// the chrome. Otherwise the user's zoom and position stay. A diagram too wide for the free area at the
// readable zoom would still lie under the card after that fit, so it is fitted once more at any zoom.
// Returns whether it fitted.
export function refitIfCovered(modeler: unknown): boolean {
  const m = modeler as ModelerLike;
  if (!isCovered(m)) return false;
  fitCanvas(modeler);
  if (isCovered(m)) fitCanvas(modeler, 0);
  return true;
}

// Fail open: a broken validator must never block rendering.
async function validateXml(
  m: ModelerLike,
  xml: string,
): Promise<{ warnings: string[]; parseError: string | null }> {
  try {
    const validation = await validateBpmnXml(xml, service<ModdleLike>(m, 'moddle'));
    return {
      warnings: validation.warnings,
      parseError: validation.ok
        ? null
        : (validation.warnings.find((warning) => PARSE_ERROR_RE.test(warning)) ?? null),
    };
  } catch {
    return { warnings: [], parseError: null };
  }
}

// The graph has errors the validator will not render. The message is the technical text (diagnostics,
// model feedback); `issues` is the same list as plain sentences, in the language of the interface.
export class SemanticValidationError extends Error {
  readonly issues: string[];

  constructor(message: string, issues: string[]) {
    super(message);
    this.name = 'SemanticValidationError';
    this.issues = issues;
  }
}

export interface DiagramTarget {
  baseXml: string;
  xml: string;
  laidOut: boolean;
  warnings: string[];
  // Engine data the XML could not carry; shown to the user once the diagram is on the canvas.
  lossy?: string[];
}

// Builds the one target diagram for a graph: normalize, semantic check,
// deterministic XML, then auto-layout when it validates. The warnings are
// semantic and layout messages only; normalize repairs go to diagnostics and
// XML validation runs on import.
export async function buildDiagramXml(graph: RichGraph): Promise<DiagramTarget> {
  // Normalize once so the semantic checks see repaired ids/lanes/subprocess
  // parents, then reuse that graph for the deterministic renderer.
  const normalizedResult = normalizeRichGraph(graph);
  const { graph: normalized } = normalizedResult;
  if (normalizedResult.warnings.length > 0) {
    recordDiagnostic(
      'info',
      'Auto-fixed',
      normalizedResult.warnings.map((warning) => warning.message).join('; '),
    );
  }
  // Cosmetic repairs stay in diagnostics; ones that drop or move content stay visible.
  const normalizeWarnings = normalizedResult.warnings
    .map((warning) => friendlyNormalizeWarning(warning, graph))
    .filter((warning) => warning.visible)
    .map((warning) => warning.text);
  const semanticIssues = validateGraphSemantics(normalized);
  // A missing branch label is a style note for what the assistant wrote (applyResult tells the user);
  // it stays out of the issues of every import and re-render.
  const semanticWarnings = semanticIssues
    .filter((issue) => issue.severity === 'warning' && issue.code !== 'unlabeled-branch')
    .map((issue) => friendlyIssue(issue, normalized));
  const semanticErrors = semanticIssues.filter((issue) => issue.severity === 'error');
  const { setBpmnImportWarnings } = useAppStore.getState();

  if (semanticErrors.length > 0) {
    const friendly = collapseRepeats(semanticErrors.map((issue) => friendlyIssue(issue, normalized)));
    setBpmnImportWarnings([...semanticWarnings, ...friendly]);
    throw new SemanticValidationError(
      `Semantic validation failed: ${semanticErrors.map((issue) => issue.message).join('; ')}`,
      friendly,
    );
  }

  // Decorated before layout, so the grid fallback and the laid-out XML both carry the ext data.
  const decorated = await decorate(graphToXml(richGraphToRenderGraph(normalized)), normalized);
  if (decorated.lossy.length > 0) {
    recordDiagnostic('warn', 'Extension data not written', decorated.lossy.join('; '));
  }
  const baseXml = decorated.xml;

  const layoutWarnings: string[] = [...normalizeWarnings, ...semanticWarnings];
  let xml = baseXml;
  let laidOut = false;

  {
    const layout = await autoLayoutXml(baseXml);
    if (!layout.ok) {
      layoutWarnings.push(t('canvas.layoutFallback'));
      recordDiagnostic('warn', 'Auto-layout fallback', layout.error);
    } else {
      let check: LayoutValidation;
      try {
        check = await validateLayoutXml(layout.xml);
      } catch (err) {
        check = {
          ok: false,
          issues: [
            {
              code: 'validator-crash',
              message: err instanceof Error ? err.message : String(err),
            },
          ],
        };
      }
      if (check.ok) {
        xml = layout.xml;
        laidOut = true;
        layoutWarnings.push(...layout.warnings);
      } else {
        layoutWarnings.push(t('canvas.layoutFallback'));
        recordDiagnostic(
          'warn',
          'Auto-layout fallback',
          check.issues[0]?.message ?? 'layout validation failed',
        );
      }
    }
  }

  return { baseXml, xml, laidOut, warnings: layoutWarnings, lossy: decorated.lossy };
}

export async function renderToModeler(
  modeler: unknown,
  graph: RichGraph,
  target?: DiagramTarget,
): Promise<void> {
  const built = target ?? (await buildDiagramXml(graph));
  const { baseXml, laidOut } = built;
  let { xml } = built;
  // Callers pass the bpmn-js Modeler from context; only these members are used.
  const m = modeler as ModelerLike;
  const layoutWarnings = [...built.warnings];
  const { setBpmnImportWarnings } = useAppStore.getState();

  let { warnings, parseError } = await validateXml(m, xml);

  if (parseError && laidOut) {
    layoutWarnings.push(t('canvas.layoutFallback'));
    recordDiagnostic('warn', 'Auto-layout fallback', 'laid-out XML could not be parsed');
    xml = baseXml;
    ({ warnings, parseError } = await validateXml(m, xml));
  }

  const combinedWarnings = collapseRepeats([...layoutWarnings, ...warnings]);
  if (layoutWarnings.length > 0) {
    recordDiagnostic('warn', 'Diagram rendered with warnings', layoutWarnings.join('; '));
  }
  if (parseError) {
    setBpmnImportWarnings(combinedWarnings);
    throw new Error(parseError);
  }

  // layoutConnections' change events start draft saves before the XML is marked.
  await runProgrammaticRender(async () => {
    await m.importXML(xml);
    layoutConnections(m, { all: xml === baseXml });
    fitCanvas(m);
    setBpmnImportWarnings(combinedWarnings);
    markProgrammaticCanvasXml(await readXml(m));
  });
  reportEngineLossy(built.lossy ?? [], graph);
}
