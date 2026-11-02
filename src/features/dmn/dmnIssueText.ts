import { t as translate, type MessageKey } from '@/i18n';
import type { DmnIssue } from '@/lib/dmn/dmnValidate';

type Translate = typeof translate;

// Codes whose `text` comes from the parser or the file itself (moddle warnings, XML errors): shown as they are.
const WHERE_KEY = {
  literal: 'dmn.v.where.literal',
  input: 'dmn.v.where.input',
  inputCell: 'dmn.v.where.inputCell',
  outputCell: 'dmn.v.where.outputCell',
  body: 'dmn.v.where.body',
} as const satisfies Record<string, MessageKey>;

const KEYS = {
  'invalid-id': 'dmn.v.invalid-id',
  'duplicate-id': 'dmn.v.duplicate-id',
  'dangling-reference': 'dmn.v.dangling-reference',
  'table-no-output': 'dmn.v.table-no-output',
  'entry-count': 'dmn.v.entry-count',
  'feel-syntax': 'dmn.v.feel',
  'feel-lint': 'dmn.v.feel',
  'c7-history-ttl-missing': 'dmn.v.c7-history-ttl-missing',
  'c7-bkm-not-executable': 'dmn.v.c7-bkm-not-executable',
  'c7-decision-service-not-executable': 'dmn.v.c7-decision-service-not-executable',
  'c7-hit-policy-unsupported': 'dmn.v.c7-hit-policy-unsupported',
  'hit-policy-no-output-values': 'dmn.v.hit-policy-no-output-values',
  'c8-feel-only': 'dmn.v.c8-feel-only',
  'c8-bkm-literal-only': 'dmn.v.c8-bkm-literal-only',
} as const satisfies Record<string, MessageKey>;

/** An issue of the validation in the language of the screen. A code without a sentence, or without its values, keeps the English text. */
export function dmnIssueText(issue: DmnIssue, t: Translate = translate): string {
  const key = (KEYS as Record<string, MessageKey | undefined>)[issue.code];
  const params = issue.params;
  if (!key || !params) return issue.text;
  if (key === 'dmn.v.feel') {
    const where = WHERE_KEY[params.place as keyof typeof WHERE_KEY];
    if (!where) return issue.text;
    return t(params.at === '' ? 'dmn.v.feel' : 'dmn.v.feel.at', {
      where: t(where, params),
      message: params.message ?? '',
      cell: params.cell ?? '',
      at: params.at ?? '',
    });
  }
  return t(key, params);
}
