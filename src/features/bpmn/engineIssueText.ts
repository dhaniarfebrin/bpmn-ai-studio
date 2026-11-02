import { t as translate, type MessageKey } from '@/i18n';
import type { EngineIssue } from '@/lib/engineLint/engineLint';

type Translate = typeof translate;

// A sentence per check code, with the values its text needs. A code without a sentence, or a report that lacks
// one of the values, keeps the English text of the report.
const SENTENCES: Record<string, { key: MessageKey; needs: string[] }> = {
  'camunda.propertyRequired': { key: 'engine.v.propertyRequired', needs: ['element', 'requiredProperty'] },
  'camunda.propertyDependentRequired': { key: 'engine.v.propertyDependentRequired', needs: ['element', 'dependentRequiredProperty', 'property'] },
  'camunda.propertyValueRequired': { key: 'engine.v.propertyValueRequired', needs: ['element', 'property', 'requiredValue'] },
  'camunda.propertyNotAllowed': { key: 'engine.v.propertyNotAllowed', needs: ['element', 'property'] },
  'camunda.propertyValueNotAllowed': { key: 'engine.v.propertyValueNotAllowed', needs: ['element', 'property'] },
  'camunda.propertyTypeNotAllowed': { key: 'engine.v.propertyTypeNotAllowed', needs: ['element', 'property'] },
  'camunda.propertyValueDuplicated': { key: 'engine.v.propertyValueDuplicated', needs: ['element', 'duplicatedProperty', 'duplicatedPropertyValue'] },
  'camunda.extensionElementRequired': { key: 'engine.v.extensionElementRequired', needs: ['element', 'requiredExtensionElement'] },
  'camunda.extensionElementNotAllowed': { key: 'engine.v.extensionElementNotAllowed', needs: ['element'] },
  'camunda.elementTypeNotAllowed': { key: 'engine.v.elementTypeNotAllowed', needs: ['element', 'elementType'] },
  'camunda.elementMultipleNotAllowed': { key: 'engine.v.elementMultipleNotAllowed', needs: ['element'] },
  'camunda.attachedToRefElementTypeNotAllowed': { key: 'engine.v.attachedToRefElementTypeNotAllowed', needs: ['element'] },
  'camunda.feelExpressionInvalid': { key: 'engine.v.feelExpressionInvalid', needs: ['element', 'property'] },
  'camunda.expressionValueNotAllowed': { key: 'engine.v.expressionValueNotAllowed', needs: ['element', 'property'] },
  'camunda.expressionRequired': { key: 'engine.v.expressionRequired', needs: ['element', 'property'] },
  'camunda.expressionNotAllowed': { key: 'engine.v.expressionNotAllowed', needs: ['element', 'property'] },
  'camunda.timerDateInPast': { key: 'engine.v.timerDateInPast', needs: ['element'] },
  'c7.implementationRequired': { key: 'engine.v.c7.implementationRequired', needs: ['element'] },
  'c7.externalTopicRequired': { key: 'engine.v.c7.externalTopicRequired', needs: ['element'] },
  'c7.calledElementRequired': { key: 'engine.v.c7.calledElementRequired', needs: ['element'] },
  'c7.timerValueRequired': { key: 'engine.v.c7.timerValueRequired', needs: ['element'] },
  'c7.timerValueInvalid': { key: 'engine.v.c7.timerValueInvalid', needs: ['element', 'value'] },
  'c7.retryCycleInvalid': { key: 'engine.v.c7.retryCycleInvalid', needs: ['element'] },
  'c7.multiInstanceCollectionRequired': { key: 'engine.v.c7.multiInstanceCollectionRequired', needs: ['element'] },
};

/** An engine check in the language of the screen. */
export function engineIssueText(issue: EngineIssue, t: Translate = translate): string {
  const sentence = SENTENCES[issue.code];
  if (!sentence || sentence.needs.some((name) => !issue.params[name])) return issue.message;
  return t(sentence.key, issue.params);
}
