import { useEffect, useState } from 'react';
import { assembleInput } from '@/features/reqdoc/reqdocInput';
import type { FormSpec } from '@/lib/forms/formSpec';
import type { DocLang, DocModel } from '@/lib/reqdoc/model';
import type { RichGraph } from '@/lib/richGraphSchema';
import type { EngineIssue } from '@/lib/engineLint/engineLint';
import { decisionViewOf, type DecisionView } from '@/lib/video/decisionScene';

export interface VideoExtras {
  decisions: DecisionView[];
  /** The requirements document (derived parts only); null until it is made, or when it was not asked for. */
  doc: DocModel | null;
}

const NONE: VideoExtras = { decisions: [], doc: null };

/**
 * What the video reads besides the diagram: the stored decision tables (for rule scenes) and, when asked, the
 * requirements document. Loaded off the main page on demand (the DMN parser and the document builder are lazy),
 * so a diagram without a Business Rule Task and without the requirements video costs nothing.
 */
export function useVideoExtras(
  graph: RichGraph | null,
  forms: Readonly<Record<string, FormSpec>>,
  lang: DocLang,
  engine: readonly EngineIssue[],
  wantDoc: boolean
): VideoExtras {
  const [extras, setExtras] = useState<VideoExtras>(NONE);
  const hasRules = !!graph?.elements.some((e) => e.type === 'bpmn:BusinessRuleTask');
  const active = !!graph && (hasRules || wantDoc);
  useEffect(() => {
    if (!graph || !active) return;
    let current = true;
    void (async () => {
      try {
        const input = await assembleInput(graph, forms, lang, engine);
        const decisions = (input.dmn?.decisions ?? []).flatMap((d) => decisionViewOf(d) ?? []);
        let doc: DocModel | null = null;
        if (wantDoc) {
          const [{ build }, { loadReqdoc }] = await Promise.all([
            import('@/lib/reqdoc/build'),
            import('@/lib/reqdoc/reqdocStorage'),
          ]);
          const state = loadReqdoc();
          doc = build(
            input.graph,
            input.forms,
            input.dmn,
            input.issues,
            lang,
            state.meta.template ?? 'prd',
            state.registry
          ).doc;
        }
        if (current) setExtras({ decisions, doc });
      } catch {
        // an unreadable decision file or document leaves the videos as they were without it
        if (current) setExtras(NONE);
      }
    })();
    return () => {
      current = false;
    };
  }, [graph, forms, lang, engine, active, wantDoc]);
  return active ? extras : NONE;
}
