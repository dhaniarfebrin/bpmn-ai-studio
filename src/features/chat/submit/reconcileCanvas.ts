import { useAppStore } from '@/store/useAppStore';
import { readXml } from '@/features/bpmn/canvasSync';
import { alignContainerIds } from '@/lib/containerIds';
import { importBpmnXml } from '@/lib/bpmnImport';
import type { RichGraph } from '@/lib/richGraphSchema';
import { recordDiagnostic } from '@/lib/diagnostics';
import { withElementNames } from '@/lib/friendlyMessages';
import { t } from '@/i18n';
import type { CanvasSync, SubmitContext } from './types';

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
        const aligned = alignContainerIds(live.graph, richGraph);
        // The live canvas carries no edit history; keep the stored one.
        baseGraph = { ...aligned, meta: richGraph.meta };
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
                .map((entry) => withElementNames(entry, live.graph))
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
