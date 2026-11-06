import type { ScreenTable } from './derive/forms';
import type { RuleTable } from './derive/rules';
import type { DocItem, DocTable } from './model';

/**
 * Moves screen tables and decision tables out of a section's lines. A table prints after the last
 * line of its screen (or after the line that introduces its decision); the lines the table says
 * again (a field line, a rule line) leave `items`, and their confirm status moves to the table row.
 * A table whose anchor line is missing is not placed and its lines stay.
 */

export interface TableWords {
  field: string;
  type: string;
  required: string;
  validation: string;
  showWhen: string;
  notes: string;
  rule: string;
  note: string;
}

type Placed = { anchor: DocItem; table: Omit<DocTable, 'after'> };

/** The same sentence twice in one list is said once. */
export function uniqueText(items: DocItem[]): DocItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.reqId ?? ''}\u0000${item.text}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const pad = (a: string[], n: number) => Array.from({ length: n }, (_, i) => a[i] ?? '');

export function placeTables(
  items: DocItem[],
  screens: readonly ScreenTable[],
  rules: readonly RuleTable[],
  words: TableWords
): { items: DocItem[]; tables: DocTable[] } {
  const dropped = new Set<DocItem>();
  const placed: Placed[] = [];

  for (const st of screens) {
    if (st.rows.length === 0) continue;
    const head = items.find((i) => i.reqId === st.reqId);
    if (!head) continue;
    const keys = new Set(st.rows.map((r) => r.key));
    const isField = (i: DocItem) =>
      !i.reqId && i.refs.length === 2 && i.refs[0] === st.taskId && keys.has(i.refs[1]);
    const lines = items.filter(
      (i) => !isField(i) && i.refs[0] === st.taskId && (i === head || !i.reqId)
    );
    items.filter(isField).forEach((i) => dropped.add(i));
    placed.push({
      anchor: lines[lines.length - 1],
      table: {
        head: [
          words.field,
          words.type,
          words.required,
          words.validation,
          words.showWhen,
          words.notes,
        ],
        rows: st.rows.map((r) => ({
          cells: [r.label, r.type, r.required, r.validation, r.showWhen, r.note],
          status: r.status,
          refs: [st.taskId, r.key],
        })),
      },
    });
  }

  for (const rt of rules) {
    if (rt.rows.length === 0) continue;
    const head = items.find((i) => !i.reqId && i.refs[0] === rt.decisionId && !dropped.has(i));
    if (!head) continue;
    const byReq = new Map(items.filter((i) => i.reqId).map((i) => [i.reqId!, i]));
    const withNote = rt.rows.some((r) => r.note);
    rt.rows.forEach((r) => {
      const line = byReq.get(r.reqId);
      if (line) dropped.add(line);
    });
    placed.push({
      anchor: head,
      table: {
        head: [words.rule, ...rt.inputs, ...rt.outputs, ...(withNote ? [words.note] : [])],
        rows: rt.rows.map((r) => ({
          cells: [
            r.reqId,
            ...pad(r.when, rt.inputs.length),
            ...pad(r.then, rt.outputs.length),
            ...(withNote ? [r.note ?? ''] : []),
          ],
          status: byReq.get(r.reqId)?.status ?? 'ok',
          refs: [rt.decisionId],
        })),
      },
    });
  }

  const kept = items.filter((i) => !dropped.has(i));
  const tables = placed
    .map(({ anchor, table }) => ({ ...table, after: kept.indexOf(anchor) + 1 }))
    .sort((a, b) => a.after - b.after);
  return { items: kept, tables };
}
