import type { RichGraphRoot } from '../richGraphSchema';
import { ROOT_LISTS } from '../rootElements';
import type { ImportContext } from './context';
import { text, type ModdleElement } from './xml';

/** Reads the message, signal, error and escalation roots into `ctx.roots`; the rest stays in `definitions`. */
export function parseRoots(ctx: ImportContext, rootElements: ModdleElement[]) {
  for (const { key, type, codeProp } of ROOT_LISTS) {
    const roots: RichGraphRoot[] = [];
    for (const raw of rootElements) {
      if (raw.$type !== type) continue;
      if (!raw.id) {
        ctx.fail(`${type} has no id`);
        continue;
      }
      if (roots.some((root) => root.id === raw.id)) {
        ctx.fail(`duplicate ${type} id ${raw.id}`);
        continue;
      }
      const code = codeProp ? text(raw, codeProp) : undefined;
      const ext = ctx.residual.of(raw);
      roots.push({
        id: raw.id,
        name: text(raw, 'name') ?? '',
        ...(code === undefined ? {} : { code }),
        ...(ext ? { ext } : {}),
      });
    }
    if (roots.length > 0) ctx.roots[key] = roots;
  }
}
