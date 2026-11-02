import { useAppStore } from '@/store/useAppStore';
import { friendlyProviderError } from '@/lib/providerErrors';
import { getProviderDisplayName } from '@/lib/providers';
import { generateNarrative } from '@/lib/reqdoc/ai/reqdocTransport';
import type { ReqDocInput } from '@/lib/reqdoc/digest';
import type { DocLang, DocTemplate, SectionId } from '@/lib/reqdoc/model';
import { idleAi, useReqdocStore } from './reqdocStore';

/**
 * Runs the AI narrative for the workspace: progress and the finished drafts go into the store, nothing is
 * written to the document. Applying a draft is the workspace's step (`withAi` + `change`). One call at a time;
 * it is aborted when the workspace closes or the template or language changes.
 */

let controller: AbortController | null = null;

export const isWriting = (): boolean => controller !== null && !controller.signal.aborted;

export function cancelAi(): void {
  controller?.abort();
}

/** Stops a running call and forgets the drafts: they were written for another template or language. */
export function discardAi(): void {
  cancelAi();
  useReqdocStore.getState().setAi(idleAi());
}

export interface WriteOptions {
  template: DocTemplate;
  lang: DocLang;
  sections: readonly SectionId[];
  /** The model the composer shows; the provider's default when absent. */
  model: string | undefined;
}

export async function writeAi(input: ReqDocInput, opts: WriteOptions): Promise<void> {
  const { setAi } = useReqdocStore.getState();
  if (isWriting() || opts.sections.length === 0) return;
  const app = useAppStore.getState();
  if (!app.isConfigured) {
    setAi({ notice: 'needs-key', error: null });
    return;
  }
  if (app.assistantBusy) {
    setAi({ notice: 'busy', error: null });
    return;
  }

  const abort = new AbortController();
  controller = abort;
  const asked = new Set<SectionId>(opts.sections);
  setAi((ai) => ({
    running: [...opts.sections],
    chars: 0,
    notice: null,
    error: null,
    failed: ai.failed.filter((id) => !asked.has(id)),
    drafts: Object.fromEntries(
      Object.entries(ai.drafts).filter(([id]) => !asked.has(id as SectionId))
    ),
  }));
  app.setAssistantBusy(true);
  try {
    const result = await generateNarrative(input, {
      template: opts.template,
      lang: opts.lang,
      sections: opts.sections,
      model: opts.model,
      signal: abort.signal,
      onProgress: (chars) => !abort.signal.aborted && setAi({ chars }),
    });
    if (abort.signal.aborted) return;
    setAi((ai) => ({
      drafts: {
        ...ai.drafts,
        ...Object.fromEntries(
          result.sections.map((s) => [s.id, { items: s.items, digest: result.digest }])
        ),
      },
      failed: [...ai.failed, ...result.failed],
    }));
  } catch (error) {
    if (!abort.signal.aborted) {
      const provider = useAppStore.getState().provider;
      setAi({ error: friendlyProviderError(error, getProviderDisplayName(provider)) });
    }
  } finally {
    if (controller === abort) {
      controller = null;
      useAppStore.getState().setAssistantBusy(false);
      setAi({ running: [], chars: 0 });
    }
  }
}
