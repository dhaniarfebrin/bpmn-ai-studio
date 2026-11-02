import { describe, expect, it } from 'vitest';
import { build } from './build';
import { richLeaveInput, templateInput, TEMPLATE_IDS } from './fixtures';
import type { ReqDocInput } from './digest';
import type { DocLang, DocTemplate } from './model';
import { renderMarkdown } from './render/markdown';

/**
 * Golden documents: the Markdown of every template as PRD and SRS in both languages, and the rich
 * leave request. The files in `__snapshots__/` double as review material; a change in wording or
 * in a deriver shows up there. Update on purpose with `vitest run -u`.
 */

const DATE = '2026-11-02';
const markdown = (input: ReqDocInput, lang: DocLang, template: DocTemplate) =>
  renderMarkdown(
    build(input.graph, input.forms, input.dmn, input.issues, lang, template, undefined, {
      date: DATE,
    }).doc
  );

describe('golden documents', () => {
  for (const template of ['prd', 'srs'] as const) {
    for (const lang of ['en', 'id'] as const) {
      for (const id of TEMPLATE_IDS) {
        it(`${template} ${id} ${lang}`, async () => {
          await expect(markdown(templateInput(id, lang), lang, template)).toMatchFileSnapshot(
            `./__snapshots__/${template}-${id}-${lang}.md`
          );
        });
      }
      it(`${template} leave-rich ${lang}`, async () => {
        await expect(markdown(richLeaveInput(), lang, template)).toMatchFileSnapshot(
          `./__snapshots__/${template}-leave-rich-${lang}.md`
        );
      });
    }
  }
});
