import { useAppStore } from '@/store/useAppStore';
import { readXml } from '@/features/bpmn/canvasSync';
import { alignContainerIds } from '@/lib/containerIds';
import { importBpmnXml } from '@/lib/bpmnImport';
import type { RichGraph } from '@/lib/richGraphSchema';
import { recordDiagnostic } from '@/lib/diagnostics';
import { friendlyImportEntry } from '@/lib/friendlyMessages';
import { t } from '@/i18n';
import type { CanvasSync, SubmitContext } from './types';

type Named = { id: string; name: string };
const named = (graph: RichGraph): Named[] => [
  ...graph.elements,
  ...(graph.pools ?? []),
  ...(graph.lanes ?? []),
];

// Ids whose name the user typed on the canvas. They stay locked: a later
// full-graph edit restores them unless the request is about them.
function lockedNames(live: RichGraph, applied: RichGraph, stored: RichGraph): string[] {
  const appliedNames = new Map(named(applied).map((item) => [item.id, item.name]));
  const renamed = named(live)
    .filter((item) => appliedNames.has(item.id) && appliedNames.get(item.id) !== item.name)
    .map((item) => item.id);
  return [
    ...new Set([
      ...(stored.meta.lockedNames ?? []),
      ...(applied.meta.lockedNames ?? []),
      ...renamed,
    ]),
  ];
}

// BPMN XML cannot carry element attributes (assignee, inputs, ...), pool role or lane role and
// responsibilities, so the re-imported canvas lacks them. Copy them by id from the stored graph
// where the live item has none, so a hand move does not change what forms and chat see. The
// condition stays the live one: it is in the XML.
function carryHints(live: RichGraph, stored: RichGraph): RichGraph {
  const elements = new Map(stored.elements.map((item) => [item.id, item]));
  const pools = new Map((stored.pools ?? []).map((item) => [item.id, item]));
  const lanes = new Map((stored.lanes ?? []).map((item) => [item.id, item]));
  return {
    ...live,
    elements: live.elements.map((item) => {
      const hints = { ...elements.get(item.id)?.attributes };
      delete hints.condition;
      return Object.keys(hints).length === 0
        ? item
        : { ...item, attributes: { ...hints, ...item.attributes } };
    }),
    pools: live.pools?.map((item) => {
      const role = pools.get(item.id)?.role;
      return item.role !== undefined || role === undefined ? item : { ...item, role };
    }),
    lanes: live.lanes?.map((item) => {
      const from = lanes.get(item.id);
      const role = item.role ?? from?.role;
      const responsibilities = item.responsibilities ?? from?.responsibilities;
      return role === item.role && responsibilities === item.responsibilities
        ? item
        : {
            ...item,
            ...(role === undefined ? {} : { role }),
            ...(responsibilities === undefined ? {} : { responsibilities }),
          };
    }),
  };
}

// Manual canvas edits exist only as XML. Re-import the live canvas so the
// model edits what the user sees, and so a later save keeps those edits.
// Returns the graph the model should edit (the stored one when in sync).
export async function reconcileCanvas(
  ctx: Pick<SubmitContext, 'modeler'>,
  richGraph: RichGraph | null,
  { applied }: Pick<CanvasSync, 'applied'>,
): Promise<RichGraph | null> {
  let baseGraph: RichGraph | null = richGraph;
  if (richGraph && applied.xml()) {
    const liveXml = await readXml(ctx.modeler);
    if (liveXml && liveXml !== applied.xml()) {
      try {
        const live = await importBpmnXml(liveXml, 'canvas.bpmn');
        const aligned = carryHints(alignContainerIds(live.graph, richGraph), richGraph);
        // The live canvas carries no edit history; keep the stored one.
        const locked = lockedNames(aligned, applied.graph() ?? richGraph, richGraph);
        baseGraph = {
          ...aligned,
          meta: locked.length > 0 ? { ...richGraph.meta, lockedNames: locked } : richGraph.meta,
        };
        // The applied XML stays on the app-written baseline so a destructive
        // fallback still warns about manual geometry.
        applied.commitGraph(baseGraph);
        if (live.skipped.length > 0) {
          const { bpmnImportWarnings, setBpmnImportWarnings } = useAppStore.getState();
          setBpmnImportWarnings([
            ...bpmnImportWarnings,
            t('chat.manualItemsSkipped', {
              items: live.skipped
                .slice(0, 3)
                .map((entry) => friendlyImportEntry(entry, live.graph, live.skippedNames))
                .join('; '),
            }),
          ]);
          recordDiagnostic(
            'warn',
            'Manual canvas sync skipped items',
            live.skipped.join('; '),
          );
        }
      } catch (err) {
        recordDiagnostic(
          'warn',
          'Manual canvas sync failed',
          err instanceof Error ? err.message : String(err),
        );
      }
    }
  }
  return baseGraph;
}
