import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importBpmnXml } from '../bpmnImport';
import { ARTIFACT_TYPES } from '../graphSchema';
import { buildScenarios } from './scenarios';
import { collectForm, onboarding, TODAY, trEn } from './testkit';

const opts = { detail: 'summary', today: TODAY, locale: 'en' } as const;
const forms = { task_collect: collectForm };

describe('buildScenarios on the onboarding process', () => {
  const set = buildScenarios(onboarding, forms, {}, trEn, opts);

  it('gives the main scenario, the message overview and four alternatives', () => {
    expect(set.scenarios.map((s) => s.id)).toEqual([
      'main',
      'messages',
      'alt1',
      'alt2',
      'alt3',
      'alt4',
    ]);
    const alts = set.scenarios.filter((s) => s.group === 'alt').map((s) => s.outcome);
    expect(alts).toEqual(['loop', 'rejoin', 'fail', 'loop']);
    expect(set.scenarios[0].outcome).toBe('ok');
    expect(set.omitted).toBe(0);
  });

  it('ends the main scenario at the happy end and lists its decisions', () => {
    const main = set.scenarios[0];
    expect(main.outcomeText).toBe('Ends: Onboarding Completed');
    expect(set.decisions.map((d) => d.id)).toEqual(['gw_docs', 'gw_path', 'gw_prob']);
  });

  it('moves the main path when the user picks another branch', () => {
    const other = buildScenarios(onboarding, forms, { gw_path: 'f9' }, trEn, opts);
    expect(other.decisions.find((d) => d.id === 'gw_path')?.chosen).toBe('f9');
    expect(other.scenarios[0].scenes.some((s) => s.elId === 'gw_par1')).toBe(false);
  });

  it('keeps every scene sane: an element, a duration and a caption', () => {
    const ids = new Set([
      ...onboarding.elements.map((e) => e.id),
      ...(onboarding.pools ?? []).map((p) => p.id),
    ]);
    const flowIds = new Set(onboarding.flows.map((f) => f.id));
    for (const s of set.scenarios) {
      expect(s.estSeconds).toBeGreaterThan(0);
      for (const scene of s.scenes) {
        expect(scene.dur, scene.id).toBeGreaterThan(0);
        expect(scene.caption.trim(), scene.id).not.toBe('');
        for (const h of scene.hl) expect(ids.has(h), `${scene.id} ${h}`).toBe(true);
        for (const f of scene.flows) expect(flowIds.has(f.id), `${scene.id} ${f.id}`).toBe(true);
      }
    }
  });

  it('does not touch the pure helpers between calls: the same input gives the same scenarios', () => {
    const again = buildScenarios(onboarding, forms, {}, trEn, opts);
    expect(JSON.stringify(again)).toBe(JSON.stringify(set));
  });
});

// Every flow node of every repo fixture is narrated by some scenario or named in `unreached`.
describe('buildScenarios on the repo fixtures', () => {
  const dirs = ['e2e/fixtures', 'src/lib/fixtures'];
  const files = dirs.flatMap((dir) =>
    readdirSync(join(process.cwd(), dir))
      .filter((f) => f.endsWith('.bpmn'))
      .map((f) => join(process.cwd(), dir, f))
  );

  it('finds the fixtures', () => expect(files.length).toBeGreaterThan(15));

  for (const file of files) {
    it(`narrates or lists everything in ${file.split('/').slice(-2).join('/')}`, async () => {
      const { graph } = await importBpmnXml(readFileSync(file, 'utf8'), file);
      const set = buildScenarios(graph, {}, {}, trEn, opts);
      const hasStart = graph.elements.some((e) => e.type === 'bpmn:StartEvent');
      if (!hasStart && graph.flows.every((f) => f.kind !== 'message')) {
        expect(set.scenarios).toHaveLength(0);
        return;
      }
      const unreached = new Set(set.unreached.map((u) => u.id));
      for (const scenario of set.scenarios)
        for (const scene of scenario.scenes) expect(scene.dur).toBeGreaterThan(0);
      const lit = new Set(set.scenarios.flatMap((s) => s.scenes.flatMap((x) => x.hl)));
      for (const el of graph.elements) {
        if (ARTIFACT_TYPES[el.type]) continue;
        const quiet =
          el.type.endsWith('Gateway') &&
          graph.flows.filter((f) => f.kind === 'sequence' && f.from === el.id).length <= 1;
        expect(lit.has(el.id) || quiet || unreached.has(el.id), `${el.id} (${el.name})`).toBe(true);
      }
    });
  }
});

const sub = async (file: string) => {
  const { graph } = await importBpmnXml(readFileSync(join(process.cwd(), file), 'utf8'), file);
  return graph;
};

describe('buildScenarios on subprocesses', () => {
  it('narrates the children of a subprocess instead of listing them as unreached', async () => {
    for (const file of [
      'e2e/fixtures/nested-boundary.bpmn',
      'e2e/fixtures/transaction.bpmn',
      'src/lib/fixtures/link.bpmn',
    ]) {
      const set = buildScenarios(await sub(file), {}, {}, trEn, opts);
      expect(set.unreached, file).toEqual([]);
    }
  });

  it('gives an event subprocess its own exception scenario', async () => {
    const set = buildScenarios(await sub('e2e/fixtures/event-subprocess.bpmn'), {}, {}, trEn, opts);
    const exc = set.scenarios.find((s) => s.group === 'exception');
    expect(exc?.question).toBe('What if "Error" happens?');
    expect(exc?.scenes.map((s) => s.kind)).toEqual(['intro', 'enter', 'start', 'auto', 'end']);
    expect(exc?.scenes[1].interrupting).toBe(true);
    expect(set.unreached).toEqual([]);
  });

  it('keeps a boundary event of a task inside a subprocess as an exception', async () => {
    const set = buildScenarios(await sub('e2e/fixtures/nested-boundary.bpmn'), {}, {}, trEn, opts);
    const exc = set.scenarios.find((s) => s.group === 'exception');
    expect(exc?.scenes.some((x) => x.kind === 'exception' && x.elId === 'timeout')).toBe(true);
  });

  const compensation = `<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d" targetNamespace="x"><bpmn:process id="p"><bpmn:startEvent id="s"/><bpmn:task id="book" name="Book hotel"/><bpmn:boundaryEvent id="comp" attachedToRef="book"><bpmn:compensateEventDefinition/></bpmn:boundaryEvent><bpmn:task id="cancelBooking" name="Cancel booking" isForCompensation="true"/><bpmn:endEvent id="e"/><bpmn:sequenceFlow id="a" sourceRef="s" targetRef="book"/><bpmn:sequenceFlow id="b" sourceRef="book" targetRef="e"/><bpmn:association id="as1" sourceRef="comp" targetRef="cancelBooking"/></bpmn:process></bpmn:definitions>`;

  it('narrates a compensation handler only inside the compensation scenario', async () => {
    const { graph } = await importBpmnXml(compensation, 'comp.bpmn');
    const set = buildScenarios(graph, {}, {}, trEn, opts);
    const withHandler = set.scenarios.filter((s) =>
      s.scenes.some((x) => x.elId === 'cancelBooking')
    );
    expect(withHandler.map((s) => s.group)).toEqual(['exception']);
    expect(withHandler[0].accent).toBe('warn');
    expect(withHandler[0].scenes.find((x) => x.kind === 'exception')?.undo).toBe(true);
    expect(set.unreached).toEqual([]);
  });

  it('ends the first sentence of an exception caption before the second one starts', async () => {
    const { graph } = await importBpmnXml(compensation, 'comp.bpmn');
    const set = buildScenarios(graph, {}, {}, trEn, opts);
    const scene = set.scenarios.flatMap((s) => s.scenes).find((x) => x.kind === 'exception');
    expect(scene?.caption).toMatch(/event\. This interrupts "Book hotel"\.$/);
  });
});
