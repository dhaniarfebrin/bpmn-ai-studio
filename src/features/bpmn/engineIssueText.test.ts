import { describe, expect, it } from 'vitest';
import { t, withLocale } from '@/i18n';
import type { EngineIssue } from '@/lib/engineLint/engineLint';
import { engineIssueText } from './engineIssueText';

const issue = (code: string, params: Record<string, string>, message = 'raw english'): EngineIssue => ({
  elementId: 'A',
  entryIds: [],
  code,
  severity: 'error',
  rule: 'camunda-compat/x',
  message,
  params,
});

describe('engineIssueText', () => {
  it('writes a camunda-compat check in the language of the screen', () => {
    const missing = issue('camunda.extensionElementRequired', { element: 'Charge card', requiredExtensionElement: 'zeebe:TaskDefinition' });
    expect(withLocale('en', () => engineIssueText(missing, t))).toBe('"Charge card" is missing a required setting (zeebe:TaskDefinition).');
    expect(withLocale('id', () => engineIssueText(missing, t))).toBe('"Charge card" belum punya pengaturan wajib (zeebe:TaskDefinition).');
  });

  it('writes one of our own Camunda 7 checks', () => {
    const own = issue('c7.calledElementRequired', { element: 'Run it' });
    expect(withLocale('en', () => engineIssueText(own, t))).toBe('"Run it" does not say which process it calls.');
    expect(withLocale('id', () => engineIssueText(own, t))).toBe('"Run it" belum menyebut proses yang dipanggil.');
  });

  it('uses the values of the report', () => {
    expect(withLocale('en', () => engineIssueText(issue('camunda.feelExpressionInvalid', { element: 'Post', property: 'type' }), t))).toBe(
      'The expression in type on "Post" is not valid FEEL.',
    );
    expect(
      withLocale('en', () => engineIssueText(issue('camunda.propertyValueDuplicated', { element: 'Post', duplicatedProperty: 'key', duplicatedPropertyValue: 'a' }), t)),
    ).toBe('"Post" uses the key "a" more than once.');
  });

  it('keeps the English text of a code without a sentence, or of a report missing a value', () => {
    expect(engineIssueText(issue('camunda.somethingNew', { element: 'A' }, 'English text'), t)).toBe('English text');
    expect(engineIssueText(issue('camunda.propertyRequired', { element: 'A' }, 'English text'), t)).toBe('English text');
  });
});
