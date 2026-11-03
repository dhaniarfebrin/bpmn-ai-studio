import { friendlyProviderError } from '@/lib/providerErrors';
import { getProviderDisplayName } from '@/lib/providers';
import { narrateScenario } from '@/lib/video/narrationTransport';
import { withNarration } from '@/lib/video/narration';
import type { Scenario, Tr } from '@/lib/video/types';
import { useAppStore } from '@/store/useAppStore';
import { encodeScenario } from './encode';
import { loadGeometry, type Geometry, type GeometrySource } from './geometry';
import { useVideoStore } from './videoStore';

/**
 * Renders the picked scenarios one after another: the diagram bitmap is made once and shared, a scenario's
 * narration (when asked for) is fetched right before its frames. One run at a time; cancel stops between frames.
 */

let controller: AbortController | null = null;

export const isRendering = (): boolean => controller !== null && !controller.signal.aborted;
export const cancelRender = (): void => controller?.abort();

export interface RunRequest {
  modeler: GeometrySource;
  scenarios: Scenario[];
  lanes: { id: string; name: string }[];
  processName: string;
  height: 720 | 1080;
  fps: 30 | 60;
  sfx: boolean;
  ai: boolean;
  /** Model for narration and for the cost line; the provider's default when empty. */
  model: string;
  /** Language name sent to the model ("English", "Indonesian"). */
  lang: string;
  tr: Tr;
}

export async function runVideos(req: RunRequest): Promise<void> {
  const video = useVideoStore.getState();
  if (isRendering() || req.scenarios.length === 0) return;
  const app = useAppStore.getState();
  if (req.ai && !app.isConfigured) {
    video.setRun({ notice: req.tr('video.notice.needsKey') });
    return;
  }
  if (req.ai && app.assistantBusy) {
    video.setRun({ notice: req.tr('video.notice.busy') });
    return;
  }

  const abort = new AbortController();
  controller = abort;
  const before = { input: app.sessionInput, output: app.sessionOutput, cost: app.sessionCost, unpriced: app.sessionUnpriced };
  video.setRun({
    running: true,
    notice: null,
    usage: null,
    jobs: req.scenarios.map((s) => ({ id: s.id, title: s.title, status: 'pending', progress: 0, narrated: false })),
  });
  if (req.ai) app.setAssistantBusy(true);

  let narrate = req.ai;
  try {
    const geo: Geometry = await loadGeometry(req.modeler);
    const laneName = (id?: string) => req.lanes.find((l) => l.id === id)?.name ?? '';
    for (const scenario of req.scenarios) {
      if (abort.signal.aborted) break;
      const { patchJob } = useVideoStore.getState();
      patchJob(scenario.id, { status: 'rendering', progress: 0 });
      try {
        let current = scenario;
        let narrated = false;
        if (narrate) {
          try {
            const sentences = await narrateScenario(scenario, {
              lang: req.lang,
              laneName,
              model: req.model || undefined,
              signal: abort.signal,
            });
            narrated = Object.keys(sentences).length > 0;
            current = withNarration(scenario, sentences);
          } catch (error) {
            if (abort.signal.aborted) break;
            // The provider failed: the rest of the run keeps the data captions instead of failing every video.
            narrate = false;
            const provider = useAppStore.getState().provider;
            useVideoStore.getState().setRun({ notice: friendlyProviderError(error, getProviderDisplayName(provider)) });
          }
        }
        const width = Math.round((req.height * 16) / 9);
        const result = await encodeScenario({
          scenario: current,
          geo,
          lanes: req.lanes,
          processName: req.processName,
          width,
          height: req.height,
          fps: req.fps,
          sfx: req.sfx,
          tr: req.tr,
          signal: abort.signal,
          onProgress: (progress) => patchJob(scenario.id, { progress }),
        });
        patchJob(scenario.id, {
          status: 'done',
          progress: 1,
          blob: result.blob,
          container: result.container,
          noAudio: req.sfx && !result.audio,
          narrated,
        });
      } catch (error) {
        if (abort.signal.aborted) break;
        patchJob(scenario.id, { status: 'error', error: error instanceof Error ? error.message : String(error) });
      }
    }
  } catch (error) {
    if (!abort.signal.aborted)
      useVideoStore.getState().setRun({ notice: error instanceof Error ? error.message : String(error) });
  } finally {
    const after = useAppStore.getState();
    const spent = after.sessionInput + after.sessionOutput - before.input - before.output;
    // A newer run may have started while this aborted one was still unwinding: it owns the shared state now.
    const current = controller === abort;
    if (current) controller = null;
    if (current && req.ai) after.setAssistantBusy(false);
    if (current) useVideoStore.getState().setRun({
      running: false,
      usage:
        req.ai && spent > 0
          ? {
              input: after.sessionInput - before.input,
              output: after.sessionOutput - before.output,
              cost: after.sessionUnpriced && !before.unpriced ? null : after.sessionCost - before.cost,
            }
          : null,
    });
    // A cancelled run leaves its unfinished videos as pending, which reads as "not rendered".
    if (current && abort.signal.aborted)
      useVideoStore.setState((s) => ({
        jobs: s.jobs.map((j) => (j.status === 'rendering' ? { ...j, status: 'pending', progress: 0 } : j)),
      }));
  }
}
