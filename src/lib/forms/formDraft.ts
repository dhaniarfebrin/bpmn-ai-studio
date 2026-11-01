/**
 * Tolerant parse of the form reply while it streams. It reads what is complete so far (task ids,
 * finished fields) so the canvas can show ghost cards, and it never throws. The result is a
 * preview only: the final data always comes from the validated reply.
 */

export interface DraftField {
  key?: string;
  kind?: string;
  label?: string;
}

export interface DraftTask {
  taskId: string;
  fields: DraftField[];
  /** The task object is closed: the model moved on to the next task or finished. */
  done: boolean;
}

export interface Draft {
  /** `waiting`: nothing yet. `variables`: the dictionary is being written. `forms`: the forms are. */
  stage: 'waiting' | 'variables' | 'forms';
  variables: number;
  tasks: DraftTask[];
}

interface Split {
  /** Complete `{...}` items of the array. */
  objects: string[];
  /** The unfinished item at the end, from its `{`, or ''. */
  rest: string;
}

/** Split the array whose first item starts at `from` (just after `[`) into complete objects. */
function splitObjects(text: string, from: number): Split {
  const objects: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '{' || c === '[') {
      if (depth === 0 && c === '{') start = i;
      depth++;
    } else if (c === '}' || c === ']') {
      if (depth === 0) return { objects, rest: '' };
      depth--;
      if (depth === 0 && c === '}' && start >= 0) {
        objects.push(text.slice(start, i + 1));
        start = -1;
      }
    }
  }
  return { objects, rest: start >= 0 ? text.slice(start) : '' };
}

function arrayStart(text: string, name: string): number {
  const m = new RegExp(`"${name}"\\s*:\\s*\\[`).exec(text);
  return m ? m.index + m[0].length : -1;
}

function tryParse(json: string): Record<string, unknown> | undefined {
  try {
    const v: unknown = JSON.parse(json);
    return typeof v === 'object' && v !== null && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

const s = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

function fieldsFrom(objects: string[]): DraftField[] {
  const out: DraftField[] = [];
  for (const raw of objects) {
    const o = tryParse(raw);
    if (o) out.push({ key: s(o.key), kind: s(o.kind), label: s(o.label) });
  }
  return out;
}

export function parseDraft(text: string): Draft {
  if (!text.trim()) return { stage: 'waiting', variables: 0, tasks: [] };
  const vStart = arrayStart(text, 'variables');
  const variables = vStart < 0 ? 0 : splitObjects(text, vStart).objects.length;
  const fStart = arrayStart(text, 'forms');
  if (fStart < 0) return { stage: 'variables', variables, tasks: [] };

  const { objects, rest } = splitObjects(text, fStart);
  const tasks: DraftTask[] = [];
  for (const raw of objects) {
    const o = tryParse(raw);
    const taskId = s(o?.taskId);
    if (!o || !taskId) continue;
    const fields = Array.isArray(o.fields)
      ? o.fields.flatMap((f): DraftField[] =>
          typeof f === 'object' && f !== null
            ? [
                {
                  key: s((f as Record<string, unknown>).key),
                  kind: s((f as Record<string, unknown>).kind),
                  label: s((f as Record<string, unknown>).label),
                },
              ]
            : []
        )
      : [];
    tasks.push({ taskId, fields, done: true });
  }
  if (rest) {
    const taskId = /"taskId"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(rest)?.[1];
    if (taskId) {
      const inner = arrayStart(rest, 'fields');
      tasks.push({
        taskId,
        fields: inner < 0 ? [] : fieldsFrom(splitObjects(rest, inner).objects),
        done: false,
      });
    }
  }
  return { stage: 'forms', variables, tasks };
}
