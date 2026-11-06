import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { createFormSpec } from '@/lib/forms/formSpec';
import { field } from '@/lib/forms/testUtils';
import { embedDecisions, extractDecisions } from '@/lib/dmn/dmnEmbed';
import { buildFormsZip } from './exportFormsZip';

const xml =
  '<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0" id="D"><bpmn:process id="P"><bpmn:userTask id="Task_1" /><bpmn:userTask id="Task_2" /></bpmn:process></bpmn:definitions>';

describe('buildFormsZip', () => {
  it('holds the linked BPMN and one .form per linked task', async () => {
    const forms = { Task_1: createFormSpec('Task_1', { fields: [field('name')] }), Gone: createFormSpec('Gone', { fields: [field('x')] }) };
    const zip = await buildFormsZip(xml, forms, 'c8', 'order.bpmn');
    const files = unzipSync(zip.bytes);
    expect(Object.keys(files).sort()).toEqual(['forms/Form_Task_1.form', 'order.bpmn']);
    expect(strFromU8(files['order.bpmn'])).toContain('formId="Form_Task_1"');
    expect(JSON.parse(strFromU8(files['forms/Form_Task_1.form']))).toMatchObject({ id: 'Form_Task_1', type: 'default' });
    expect(zip.linked).toBe(1);
  });

  it('keeps the plain BPMN when no task has a form', async () => {
    const zip = await buildFormsZip(xml, {}, 'c7', 'order.bpmn');
    expect(Object.keys(unzipSync(zip.bytes))).toEqual(['order.bpmn']);
    expect(strFromU8(unzipSync(zip.bytes)['order.bpmn'])).toBe(xml);
  });

  it('keeps decisions embedded in the BPMN it is given', async () => {
    const dmn = '<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" id="d" />';
    const zip = await buildFormsZip(embedDecisions(xml, dmn), {}, 'c7', 'order.bpmn');
    expect(extractDecisions(strFromU8(unzipSync(zip.bytes)['order.bpmn']))).toBe(dmn);
  });
});
