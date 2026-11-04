import type { DocTemplate } from '@/lib/reqdoc/model';
import { t } from '@/i18n';
import type { SubmitContext } from './types';

// The reply to "make a PRD": posted by code, with the button that opens the document workspace on that template.
export function postReqdocReply(ctx: SubmitContext, template: DocTemplate) {
  const text = t('reqdoc.chat.ready', { document: template.toUpperCase() });
  ctx.updateMessages((prev) => [...prev, { role: 'assistant', display: text, payload: text, openReqdoc: template }]);
}
