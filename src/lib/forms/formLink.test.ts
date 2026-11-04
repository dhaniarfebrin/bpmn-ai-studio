import { describe, expect, it } from 'vitest';
import { createModdle } from '../bpmnModdle';
import { formIdFor, linkFormsInXml } from './formLink';

const NS =
  'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0" xmlns:camunda="http://camunda.org/schema/1.0/bpmn"';
const diagram = (task: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><bpmn:definitions ${NS} id="D"><bpmn:process id="P" isExecutable="true">${task}</bpmn:process></bpmn:definitions>`;
const TASK = '<bpmn:userTask id="Task_1" name="Fill" />';

async function reparse(xml: string, target: 'c7' | 'c8') {
  const { rootElement } = await createModdle(target).fromXML(xml);
  return (rootElement as unknown as { rootElements: { flowElements: Record<string, unknown>[] }[] }).rootElements[0].flowElements[0] as {
    get(n: string): unknown;
    extensionElements?: { values: { $type: string; get(n: string): unknown }[] };
  };
}

describe('linkFormsInXml', () => {
  it('links a C8 task through zeebe:formDefinition and parses back', async () => {
    const result = await linkFormsInXml(diagram(TASK), ['Task_1'], 'c8');
    expect(result.linked).toEqual([{ taskId: 'Task_1', formId: 'Form_Task_1' }]);
    const task = await reparse(result.xml, 'c8');
    const def = task.extensionElements?.values.find((v) => v.$type === 'zeebe:FormDefinition');
    expect(def?.get('formId')).toBe('Form_Task_1');
  });

  it('links a C7 task through camunda:formRef and the latest binding', async () => {
    const result = await linkFormsInXml(diagram(TASK), ['Task_1'], 'c7');
    const task = await reparse(result.xml, 'c7');
    expect(task.get('camunda:formRef')).toBe('Form_Task_1');
    expect(task.get('camunda:formRefBinding')).toBe('latest');
  });

  it('leaves a task with its own form alone and lists it', async () => {
    const own = '<bpmn:userTask id="Task_1"><bpmn:extensionElements><zeebe:formDefinition formKey="camunda-forms:bpmn:x" /></bpmn:extensionElements></bpmn:userTask>';
    const result = await linkFormsInXml(diagram(own), ['Task_1'], 'c8');
    expect(result.linked).toEqual([]);
    expect(result.skipped).toEqual([{ taskId: 'Task_1', reason: 'formKey' }]);
    expect(result.xml).toContain('camunda-forms:bpmn:x');
    const c7 = await linkFormsInXml(diagram('<bpmn:userTask id="Task_1" camunda:formKey="k" />'), ['Task_1'], 'c7');
    expect(c7.skipped).toEqual([{ taskId: 'Task_1', reason: 'formKey' }]);
  });

  it('replaces the C8 placeholder reference but keeps a real one', async () => {
    const holder = (ref: string) =>
      `<bpmn:userTask id="Task_1"><bpmn:extensionElements><zeebe:userTask /><zeebe:formDefinition externalReference="${ref}" /></bpmn:extensionElements></bpmn:userTask>`;
    const replaced = await linkFormsInXml(diagram(holder('placeholder')), ['Task_1'], 'c8');
    expect(replaced.linked.length).toBe(1);
    expect(replaced.xml).not.toContain('externalReference');
    expect(replaced.xml).toContain('zeebe:userTask');
    const kept = await linkFormsInXml(diagram(holder('https://x.test/form')), ['Task_1'], 'c8');
    expect(kept.skipped).toEqual([{ taskId: 'Task_1', reason: 'externalReference' }]);
  });

  it('ignores tasks without a form and plain BPMN', async () => {
    expect((await linkFormsInXml(diagram(TASK), ['Other'], 'c8')).linked).toEqual([]);
    const none = await linkFormsInXml(diagram(TASK), ['Task_1'], 'none');
    expect(none).toEqual({ xml: diagram(TASK), linked: [], skipped: [] });
  });

  it('makes the form id NCName-safe', () => {
    expect(formIdFor('Activity_1a')).toBe('Form_Activity_1a');
    expect(formIdFor('a b')).toBe('Form_a_b');
  });
});
