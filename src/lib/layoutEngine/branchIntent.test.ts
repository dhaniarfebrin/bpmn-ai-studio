// @vitest-environment node
import { BpmnModdle, type ModdleElement } from 'bpmn-moddle';
import { describe, expect, it } from 'vitest';
import { classifyBranches, polarityOfText } from './layout/BranchIntent.js';

const NS = 'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"';

async function flowsOf(body: string): Promise<{ gateway: ModdleElement; edges: ModdleElement[]; outgoingOf: (node: ModdleElement) => ModdleElement[] }> {
  const xml = `<bpmn:definitions ${NS} id="D" targetNamespace="x"><bpmn:process id="P">${body}</bpmn:process></bpmn:definitions>`;
  const { rootElement } = await new BpmnModdle().fromXML(xml);
  const flowElements = ((rootElement as ModdleElement).rootElements as ModdleElement[])[0].flowElements as ModdleElement[];
  const byId = new Map(flowElements.map((e) => [e.id as string, e]));
  const gateway = byId.get('gw') as ModdleElement;
  const outgoingOf = (node: ModdleElement) => flowElements.filter((e) => e.$type === 'bpmn:SequenceFlow' && e.sourceRef === node);
  return { gateway, edges: gateway.outgoing as ModdleElement[], outgoingOf };
}

describe('polarityOfText', () => {
  it.each([
    ['Yes', 1],
    ['Ya', 1],
    ['Approved', 1],
    ['Disetujui', 1],
    ['In stock', 1],
    ['Stok tersedia', 1],
    ['${approved}', 1],
    ['No', -1],
    ['Tidak', -1],
    ['Rejected', -1],
    ['Ditolak', -1],
    ['Out of stock', -1],
    ['Not approved', -1],
    ['Tidak disetujui', -1],
    ['${!inStock}', -1],
    ['${approved == false}', -1],
    ['Cancel order', -1],
    ['Express', 0],
    ['Amount > 1000', 0],
    ['', 0],
  ])('%s -> %i', (text, polarity) => {
    expect(polarityOfText(text)).toBe(polarity);
  });
});

describe('classifyBranches', () => {
  const split = (a: string, b: string, extra = '') =>
    `<bpmn:startEvent id="s"><bpmn:outgoing>f0</bpmn:outgoing></bpmn:startEvent>
     <bpmn:sequenceFlow id="f0" sourceRef="s" targetRef="gw" />
     <bpmn:exclusiveGateway id="gw" ${extra}><bpmn:outgoing>fa</bpmn:outgoing><bpmn:outgoing>fb</bpmn:outgoing></bpmn:exclusiveGateway>
     ${a}${b}
     <bpmn:task id="ta" /><bpmn:task id="tb" />
     <bpmn:endEvent id="ea" name="Done" /><bpmn:endEvent id="eb" name="Order cancelled" />
     <bpmn:sequenceFlow id="ga" sourceRef="ta" targetRef="ea" /><bpmn:sequenceFlow id="gb" sourceRef="tb" targetRef="eb" />`;

  it('takes the labelled positive branch as main, whichever comes first', async () => {
    const yes = '<bpmn:sequenceFlow id="fa" name="Yes" sourceRef="gw" targetRef="ta" />';
    const no = '<bpmn:sequenceFlow id="fb" name="No" sourceRef="gw" targetRef="tb" />';
    for (const [a, b] of [[yes, no], [no.replace('fb', 'fa').replace('tb', 'ta'), yes.replace('fa', 'fb').replace('ta', 'tb')]]) {
      const { gateway, edges, outgoingOf } = await flowsOf(split(a, b));
      const result = classifyBranches(gateway, edges, outgoingOf);
      expect(result.classified).toBe(true);
      if (result.classified) expect(result.main.name).toBe('Yes');
    }
  });

  it('beats the default flag: default on the negative branch does not make it main', async () => {
    const yes = '<bpmn:sequenceFlow id="fa" name="Yes" sourceRef="gw" targetRef="ta" />';
    const no = '<bpmn:sequenceFlow id="fb" name="No" sourceRef="gw" targetRef="tb" />';
    const { gateway, edges, outgoingOf } = await flowsOf(split(yes, no, 'default="fb"'));
    const result = classifyBranches(gateway, edges, outgoingOf);
    expect(result.classified && result.main.id).toBe('fa');
  });

  it('reads the condition when the flow has no name', async () => {
    const a = '<bpmn:sequenceFlow id="fa" sourceRef="gw" targetRef="ta"><bpmn:conditionExpression>${!inStock}</bpmn:conditionExpression></bpmn:sequenceFlow>';
    const b = '<bpmn:sequenceFlow id="fb" sourceRef="gw" targetRef="tb"><bpmn:conditionExpression>${inStock}</bpmn:conditionExpression></bpmn:sequenceFlow>';
    const { gateway, edges, outgoingOf } = await flowsOf(split(a, b));
    const result = classifyBranches(gateway, edges, outgoingOf);
    expect(result.classified && result.main.id).toBe('fb');
  });

  it('reads the end events a branch reaches when the flows are unnamed', async () => {
    const a = '<bpmn:sequenceFlow id="fa" sourceRef="gw" targetRef="tb" />';
    const b = '<bpmn:sequenceFlow id="fb" sourceRef="gw" targetRef="ta" />';
    const { gateway, edges, outgoingOf } = await flowsOf(split(a, b));
    const result = classifyBranches(gateway, edges, outgoingOf);
    // fa reaches "Order cancelled", fb reaches "Done".
    expect(result.classified && result.main.id).toBe('fb');
  });

  it('decides nothing without a signal, so the caller keeps its own rule', async () => {
    const a = '<bpmn:sequenceFlow id="fa" name="Express" sourceRef="gw" targetRef="ta" />';
    const b = '<bpmn:sequenceFlow id="fb" name="Standard" sourceRef="gw" targetRef="ta" />';
    const { gateway, edges, outgoingOf } = await flowsOf(split(a, b).replace('name="Order cancelled"', 'name="Done"'));
    expect(classifyBranches(gateway, edges, outgoingOf).classified).toBe(false);
  });

  it('ignores parallel forks', async () => {
    const yes = '<bpmn:sequenceFlow id="fa" name="Yes" sourceRef="gw" targetRef="ta" />';
    const no = '<bpmn:sequenceFlow id="fb" name="No" sourceRef="gw" targetRef="tb" />';
    const { gateway, edges, outgoingOf } = await flowsOf(split(yes, no).replace('exclusiveGateway', 'parallelGateway').replace('exclusiveGateway', 'parallelGateway'));
    expect(classifyBranches(gateway, edges, outgoingOf).classified).toBe(false);
  });
});
