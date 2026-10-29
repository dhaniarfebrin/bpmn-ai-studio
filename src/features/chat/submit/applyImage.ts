import type { RichGraph } from '@/lib/richGraphSchema';
import { withProcessPool } from '@/lib/richGraphBlackBox';
import { appendEditEntry } from '@/lib/richGraphStorage';
import { t } from '@/i18n';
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
    const msg = err instanceof Error ? err.message : String(err);
    return { kind: 'failed', renderError: t('errors.renderFailed', { message: msg }) };
  }
  clearAttachment();
  ctx.updateMessages((prev) => [
    ...prev,
    { role: 'assistant', display: graph.description, payload: graph.description },
  ]);
  ctx.notify({
    kind: 'diagram-generated',
    title: t('chat.generated'),
    detail: graph.description,
  });
  return { kind: 'applied' };
}
