import { list, text, type ModdleElement } from './xml';

type Described = ModdleElement & { $attrs?: Record<string, string> };

/**
 * The `bpmn:documentation` of an element as a plain `description`. It becomes one only when it
 * is exactly one plain-text entry with some text in it; anything else (several entries, a
 * format other than text/plain, extension elements, foreign attributes) stays in the element's
 * `ext`, so `keep` then names `documentation` and the residual walker keeps it. The `id` of a
 * documentation entry is not kept.
 */
export function documentationOf(raw: ModdleElement): { description?: string; keep: string[] } {
  const entries = list(raw, 'documentation') as Described[];
  if (entries.length === 0) return { keep: [] };
  const [entry] = entries;
  const body = text(entry, 'text');
  const format = text(entry, 'textFormat');
  const plain =
    entries.length === 1 &&
    body !== undefined &&
    body.trim() !== '' &&
    (format === undefined || format === 'text/plain') &&
    Object.keys(entry.$attrs ?? {}).length === 0 &&
    list(entry, 'documentation').length === 0 &&
    entry.extensionElements === undefined;
  return plain ? { description: body, keep: [] } : { keep: ['documentation'] };
}
