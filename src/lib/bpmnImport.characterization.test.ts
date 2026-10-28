import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { importBpmnXml } from './bpmnImport';
import sampleXml from './fixtures/sample.bpmn?raw';

const fixtureDir = path.resolve(__dirname, '../../e2e/fixtures');
const fixtures = readdirSync(fixtureDir)
  .filter((name) => name.endsWith('.bpmn'))
  .sort();

const twoCollaborations = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Defs_1">
  <bpmn:collaboration id="Collab_1">
    <bpmn:participant id="Part_1" name="A" processRef="Process_1" />
  </bpmn:collaboration>
  <bpmn:collaboration id="Collab_2">
    <bpmn:participant id="Part_2" name="B" processRef="Process_2" />
  </bpmn:collaboration>
  <bpmn:process id="Process_1"><bpmn:startEvent id="S1" /></bpmn:process>
  <bpmn:process id="Process_2"><bpmn:startEvent id="S2" /></bpmn:process>
</bpmn:definitions>`;

const manyIssues = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Defs_1">
  <bpmn:process id="Process_1">
    <bpmn:laneSet id="LS1">
      <bpmn:lane id="L1"><bpmn:flowNodeRef>A</bpmn:flowNodeRef><bpmn:flowNodeRef>Ghost</bpmn:flowNodeRef></bpmn:lane>
      <bpmn:lane id="L2"><bpmn:flowNodeRef>A</bpmn:flowNodeRef></bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="S" />
    <bpmn:task id="A" />
    <bpmn:task id="A" />
    <bpmn:exclusiveGateway id="G" default="NoSuchFlow" />
    <bpmn:subProcess id="Sub"><bpmn:task id="Inner" /></bpmn:subProcess>
    <bpmn:sequenceFlow id="F1" sourceRef="S" targetRef="A" />
    <bpmn:sequenceFlow id="F1" sourceRef="S" targetRef="A" />
    <bpmn:sequenceFlow id="F2" sourceRef="A" targetRef="Inner" />
    <bpmn:sequenceFlow id="F3" sourceRef="A" targetRef="Missing" />
    <bpmn:sequenceFlow id="F4" sourceRef="A" />
  </bpmn:process>
</bpmn:definitions>`;

async function importError(xml: string): Promise<{ message: string; issues: unknown }> {
  try {
    await importBpmnXml(xml);
  } catch (error) {
    const e = error as Error & { issues?: unknown };
    return { message: e.message, issues: e.issues };
  }
  throw new Error('expected import to fail');
}

describe('importBpmnXml characterization', () => {
  beforeEach(() => {
    // meta.createdAt/updatedAt come from the clock.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  for (const name of fixtures) {
    it(`imports e2e fixture ${name}`, async () => {
      const xml = readFileSync(path.join(fixtureDir, name), 'utf8');
      expect(await importBpmnXml(xml, name)).toMatchSnapshot();
    });
  }

  it('imports the Explore sample', async () => {
    expect(await importBpmnXml(sampleXml, 'sample.bpmn')).toMatchSnapshot();
  });

  it('rejects invalid XML', async () => {
    expect(await importError('<not-xml')).toMatchSnapshot();
  });

  it('reports many issues in order', async () => {
    expect(await importError(manyIssues)).toMatchSnapshot();
  });

  it('rejects two collaborations', async () => {
    expect(await importError(twoCollaborations)).toMatchSnapshot();
  });
});
