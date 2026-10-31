import { describe, expect, it } from 'vitest';
import { MARKER } from '@/lib/enginePlaceholders';
import { markPlaceholderFields, type PanelElement } from './placeholderFields';

const owner = (type: 'zeebe' | 'camunda', value: string, extra: Partial<NonNullable<PanelElement['businessObject']>> = {}): PanelElement => ({
  id: 'Task',
  businessObject: {
    id: 'Task',
    extensionElements: {
      values: [
        type === 'zeebe'
          ? { $type: 'zeebe:Properties', properties: [{ name: MARKER, value }] }
          : { $type: 'camunda:Properties', values: [{ name: MARKER, value }] },
      ],
    },
    ...extra,
  },
});

function panel(entries: Record<string, string>) {
  const root = document.createElement('div');
  root.innerHTML = `<div class="bio-properties-panel-group" data-group-id="group-taskDefinition">
    <div class="bio-properties-panel-group-header"><div class="bio-properties-panel-group-header-title">Task definition</div></div>
    ${Object.entries(entries)
      .map(([id, value]) => `<div class="bio-properties-panel-entry" data-entry-id="${id}"><input type="text" value="${value}"></div>`)
      .join('')}
  </div>`;
  return root;
}

const header = (root: Element) => root.querySelector('.bio-properties-panel-group-header')!;

describe('markPlaceholderFields', () => {
  it('marks the entry that still holds the placeholder, and its group header', () => {
    const root = panel({ taskDefinitionType: 'placeholder', taskDefinitionRetries: '3' });
    markPlaceholderFields(root, owner('zeebe', 'implementation'));
    expect(root.querySelector('[data-entry-id="taskDefinitionType"]')!.hasAttribute('data-placeholder')).toBe(true);
    expect(root.querySelector('[data-entry-id="taskDefinitionRetries"]')!.hasAttribute('data-placeholder')).toBe(false);
    expect(header(root).getAttribute('data-placeholder-label')).toBe('placeholder');
  });

  it('does not mark a field the user already replaced', () => {
    const root = panel({ taskDefinitionType: 'send-mail' });
    markPlaceholderFields(root, owner('zeebe', 'implementation'));
    expect(root.querySelector('[data-placeholder]')).toBeNull();
    expect(header(root).hasAttribute('data-placeholder-label')).toBe(false);
  });

  it('clears the marks once the value changes, and when another element is shown', () => {
    const root = panel({ taskDefinitionType: 'placeholder' });
    const element = owner('zeebe', 'implementation');
    markPlaceholderFields(root, element);
    root.querySelector('input')!.value = 'real';
    markPlaceholderFields(root, element);
    expect(root.querySelector('[data-placeholder]')).toBeNull();
    expect(header(root).hasAttribute('data-placeholder-label')).toBe(false);
    root.querySelector('input')!.value = 'placeholder';
    markPlaceholderFields(root, element);
    expect(root.querySelector('[data-placeholder]')).not.toBeNull();
    markPlaceholderFields(root, { id: 'Other', businessObject: { id: 'Other' } });
    expect(root.querySelector('[data-placeholder]')).toBeNull();
  });

  it('reads the Camunda 7 marker and its topic', () => {
    const root = panel({ externalTopic: 'placeholder' });
    markPlaceholderFields(root, owner('camunda', 'implementation.topic'));
    expect(root.querySelector('[data-entry-id="externalTopic"]')!.hasAttribute('data-placeholder')).toBe(true);
  });

  it('marks a timer value and a named root by its decoded name', () => {
    const timer = panel({ timerEventDefinitionValue: 'PT1M' });
    markPlaceholderFields(timer, owner('zeebe', 'timer'));
    expect(timer.querySelector('[data-placeholder]')).not.toBeNull();
    const message = panel({ messageName: 'Order received' });
    markPlaceholderFields(message, owner('zeebe', 'message:Message_1:Order%20received'));
    expect(message.querySelector('[data-placeholder]')).not.toBeNull();
  });

  it('marks the condition of a sequence flow that its gateway placeholdered', () => {
    const root = panel({ conditionExpression: '=false' });
    const gateway = owner('zeebe', 'condition:Flow_1;default:Flow_2').businessObject;
    markPlaceholderFields(root, { id: 'Flow_1', businessObject: { id: 'Flow_1', sourceRef: gateway } });
    expect(root.querySelector('[data-placeholder]')).not.toBeNull();
    const other = panel({ conditionExpression: '=false' });
    markPlaceholderFields(other, { id: 'Flow_9', businessObject: { id: 'Flow_9', sourceRef: gateway } });
    expect(other.querySelector('[data-placeholder]')).toBeNull();
  });
});
