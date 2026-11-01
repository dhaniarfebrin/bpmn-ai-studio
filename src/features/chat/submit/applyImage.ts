import type { RichGraph } from '@/lib/richGraphSchema';
import { withProcessPool } from '@/lib/richGraphBlackBox';
import { appendEditEntry } from '@/lib/richGraphStorage';
import { recordDiagnostic } from '@/lib/diagnostics';
import { t } from '@/i18n';
import { newDiagramReview } from '../opsSummary';
import type { ApplyOutcome, SubmitContext } from './types';

// Puts a diagram generated from an image on the canvas, replacing the old one.
// 'applied' already cleared the attachment and posted its chat message.
// The edit history goes to the model, so its image tag stays English.
export async function applyImage(
  ctx: Pick<SubmitContext, 'updateMessages' | 'notify'>,
  { prompt, imageName, generated }: { prompt: string; imageName: string; generated: RichGraph },
  replaceDiagram: (graph: RichGraph, label: string) => Promise<void>,
  clearAttachment: () => void,
): Promise<Extract<ApplyOutcome, { kind: 'applied' } | { kind: 'failed' }>> {
  // Black boxes next to a process with no pool of its own: store that pool, as for other replies.
  const graph = appendEditEntry(
    { ...withProcessPool(generated), meta: { ...generated.meta, editHistory: [] } },
    {
      timestamp: new Date().toISOString(),
      prompt: `${prompt} [image: ${imageName}]`.trim(),
      summary: generated.description,
    },
  );
  try {
    await replaceDiagram(graph, t('snapshot.beforeImage', { file: imageName }));
  } catch (err) {
    recordDiagnostic('error', 'Render failed', err instanceof Error ? err.message : String(err));
    return { kind: 'failed', renderError: t('errors.renderFailedGeneric') };
  }
  clearAttachment();
  const review = newDiagramReview(graph);
  ctx.updateMessages((prev) => [
    ...prev,
    {
      role: 'assistant',
      display: review ? `${graph.description}\n${review}` : graph.description,
      payload: graph.description,
    },
  ]);
  ctx.notify({
    kind: 'diagram-generated',
    title: t('chat.generated'),
    detail: graph.description,
  });
  return { kind: 'applied' };
}
