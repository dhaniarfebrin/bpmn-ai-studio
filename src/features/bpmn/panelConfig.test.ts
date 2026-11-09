import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error - untyped bpmn-js package
import { CamundaPlatformTooltipProvider, ZeebeTooltipProvider } from 'bpmn-js-properties-panel';
import { withLocale } from '@/i18n';
import { panelEn } from '@/i18n/panel.en';
import { panelId } from '@/i18n/panel.id';
import { panelConfig } from './panelConfig';

// The panel package only ships ES modules without file extensions, which vitest cannot load here.
vi.mock('bpmn-js-properties-panel', () => ({
  CamundaPlatformTooltipProvider: { c7: true },
  ZeebeTooltipProvider: { c8: true },
}));

describe('panelConfig', () => {
  it('plain BPMN opens General only and has no tooltip, only the hint under the element note', () => {
    const config = panelConfig('none');
    expect(Object.keys(config.layout.groups)).toEqual(['general']);
    expect(config.tooltip).toBeUndefined();
    expect(Object.keys(config.description)).toEqual(['documentation']);
    expect(withLocale('en', () => config.description.documentation({}))).toBe(panelEn['panel.help.documentation']);
  });

  it('Camunda 8 opens its task groups and uses the Zeebe tooltips', () => {
    const config = panelConfig('c8');
    expect(Object.keys(config.layout.groups)).toEqual(['general', 'taskDefinition', 'assignmentDefinition', 'calledDecision']);
    expect(Object.values(config.layout.groups).every((group) => group.open)).toBe(true);
    expect(config.tooltip).toBe(ZeebeTooltipProvider);
    expect(Object.keys(config.description)).toEqual(
      expect.arrayContaining(['documentation', 'taskDefinitionType', 'messageSubscriptionCorrelationKey', 'targetProcessId', 'conditionExpression', 'formId']),
    );
  });

  it('Camunda 7 opens its task groups and uses the Camunda tooltips', () => {
    const config = panelConfig('c7');
    expect(Object.keys(config.layout.groups)).toEqual([
      'general',
      'CamundaPlatform__Implementation',
      'CamundaPlatform__UserAssignment',
      'CamundaPlatform__ExternalTask',
    ]);
    expect(config.tooltip).toBe(CamundaPlatformTooltipProvider);
    expect(Object.keys(config.description)).toEqual(
      expect.arrayContaining(['documentation', 'externalTopic', 'assignee', 'candidateGroups', 'asynchronousContinuationBefore', 'historyTimeToLive', 'calledElement', 'formKey']),
    );
  });

  it('reads the help text in the language that is current when the entry renders', () => {
    const config = panelConfig('c8');
    const help = config.description.taskDefinitionType;
    expect(withLocale('en', () => help({}))).toBe(panelEn['panel.help.taskDefinitionType']);
    expect(withLocale('id', () => help({}))).toBe(panelId['panel.help.taskDefinitionType']);
  });

  it('has a different, non-empty Indonesian text for every help key and the same variables', () => {
    const vars = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(panelEn) as (keyof typeof panelEn)[]) {
      expect(panelId[key].trim(), key).not.toBe('');
      expect(panelId[key], key).not.toBe(panelEn[key]);
      expect(vars(panelId[key]), key).toEqual(vars(panelEn[key]));
    }
    expect(Object.keys(panelId).sort()).toEqual(Object.keys(panelEn).sort());
  });
});
