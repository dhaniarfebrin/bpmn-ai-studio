// @vitest-environment node
import { BpmnModdle, type ModdleElement } from 'bpmn-moddle';
import { describe, expect, it } from 'vitest';
import { labelSizes, taskTextFits } from '../polishLayout/labelText';
import { layoutProcess } from './index.js';

const LONG = 'Kirim Notifikasi Kuota Tidak Cukup Kepada Karyawan';
const WORD = 'Pneumonoultramicroscopicsilicovolcanoconiosis';
const XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D" targetNamespace="t">
  <bpmn:process id="P" isExecutable="false">
    <bpmn:startEvent id="s" name="Mulai" />
    <bpmn:userTask id="long" name="${LONG}" />
    <bpmn:userTask id="three" name="Check the leave quota balance" />
    <bpmn:userTask id="short" name="Review" />
    <bpmn:task id="plain" name="${LONG}" />
    <bpmn:task id="word" name="${WORD}" />
    <bpmn:endEvent id="e" name="Kuota Tidak Cukup" />
    <bpmn:sequenceFlow id="f1" sourceRef="s" targetRef="long" />
    <bpmn:sequenceFlow id="f2" sourceRef="long" targetRef="three" />
    <bpmn:sequenceFlow id="f3" sourceRef="three" targetRef="short" />
    <bpmn:sequenceFlow id="f4" sourceRef="short" targetRef="plain" />
    <bpmn:sequenceFlow id="f5" sourceRef="plain" targetRef="word" />
    <bpmn:sequenceFlow id="f6" sourceRef="word" targetRef="e" />
  </bpmn:process>
</bpmn:definitions>`;

async function shapes(): Promise<Map<string, ModdleElement>> {
  const { rootElement: defs } = await new BpmnModdle().fromXML((await layoutProcess(XML)).xml);
  const plane = (defs.diagrams as ModdleElement[])[0].plane as ModdleElement;
  return new Map((plane.planeElement as ModdleElement[]).map((pe) => [(pe.bpmnElement as ModdleElement).id as string, pe]));
}
const bounds = (pe: ModdleElement | undefined) => pe?.bounds as { width: number; height: number };

describe('engine sizes from text', () => {
  it('makes a task tall (then wide) enough that its name clears the type icon', async () => {
    const di = await shapes();
    expect(bounds(di.get('three'))).toMatchObject({ width: 100, height: 100 });
    const long = bounds(di.get('long'));
    expect(long.width * long.height).toBeGreaterThan(100 * 80);
    expect(taskTextFits('bpmn:UserTask', LONG, long.width, long.height)).toBe(true);
    expect(bounds(di.get('short'))).toMatchObject({ width: 100, height: 80 });
    // No icon: five lines fit in the default box.
    expect(bounds(di.get('plain'))).toMatchObject({ width: 100, height: 80 });
    // A word wider than the task widens it, so the word is not cut in two.
    const word = bounds(di.get('word'));
    expect(word.width).toBeGreaterThan(100);
    expect(taskTextFits('bpmn:Task', WORD, word.width, word.height)).toBe(true);
  });

  it('sizes an external label the way bpmn-js wraps it', async () => {
    const label = (await shapes()).get('e')?.label as ModdleElement;
    expect(label.bounds).toMatchObject(labelSizes('Kuota Tidak Cukup')[0]);
  });
});
