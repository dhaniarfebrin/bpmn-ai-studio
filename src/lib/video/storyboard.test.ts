import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importBpmnXml } from '../bpmnImport';
import { FORM_POP_LAG, FORM_START, FORM_STEP, MAX_TRACKS } from './layout';
import { buildScenarios } from './scenarios';
import { endOutcome, peerName } from './storyboard';
import type { GraphIndex } from './trace';
import type { El } from './types';
import { createFormSpec } from '../forms/formSpec';
import { collectForm, onboarding, TODAY, trEn } from './testkit';

const opts = { detail: 'summary', today: TODAY, locale: 'en' } as const;

describe('storyboard of the onboarding process', () => {
  const withForm = buildScenarios(onboarding, { task_collect: collectForm }, {}, trEn, opts)
    .scenarios[0];
  const without = buildScenarios(onboarding, {}, {}, trEn, opts).scenarios[0];

  it('shows a form scene only on a user task that has a form', () => {
    const forms = withForm.scenes.filter((s) => s.kind === 'form');
    expect(forms.map((s) => s.elId)).toEqual(['task_collect']);
    expect(without.scenes.filter((s) => s.kind === 'form')).toHaveLength(0);
    const scene = forms[0];
    expect(scene.formFields).toHaveLength(4);
    expect(scene.moreFields).toBe(1);
    expect(scene.totalFields).toBe(5);
    expect(scene.formFields?.find((f) => f.kind === 'date')?.value).toMatch(/2026/);
    expect(scene.formFields?.find((f) => f.kind === 'file')?.value).toBe('document.pdf');
  });

  it('shows more fields in full detail', () => {
    const full = buildScenarios(onboarding, { task_collect: collectForm }, {}, trEn, {
      ...opts,
      detail: 'full',
    });
    const scene = full.scenarios[0].scenes.find((s) => s.kind === 'form');
    expect(scene?.formFields).toHaveLength(5);
    expect(scene?.moreFields).toBe(0);
  });

  it('gives the same sample values on the same day', () => {
    const again = buildScenarios(onboarding, { task_collect: collectForm }, {}, trEn, opts)
      .scenarios[0];
    expect(again.scenes.find((s) => s.kind === 'form')?.formFields).toEqual(
      withForm.scenes.find((s) => s.kind === 'form')?.formFields
    );
  });

  it('numbers the steps and starts every video with an intro', () => {
    expect(withForm.scenes[0].kind).toBe('intro');
    const last = withForm.scenes.filter((s) => s.elId);
    expect(last[last.length - 1].pos).toEqual({ i: last.length, n: last.length });
  });

  it('shows the incoming message on the start event and the parallel group as tracks', () => {
    const start = withForm.scenes.find((s) => s.kind === 'start');
    expect(start?.msgIn[0].name).toBe('Offer Accepted');
    expect(withForm.scenes.find((s) => s.kind === 'parallel')?.tracks).toHaveLength(3);
  });

  it('draws the message overview with one scene per message flow', () => {
    const overview = buildScenarios(onboarding, {}, {}, trEn, opts).scenarios.find(
      (s) => s.group === 'messages'
    );
    expect(overview?.scenes.filter((s) => s.kind === 'message')).toHaveLength(3);
    expect(overview?.scenes.every((s) => s.dur > 0 && s.caption.length > 0)).toBe(true);
  });
});

describe('exceptions', () => {
  it('turns a boundary event on a main-path task into its own scenario', async () => {
    const xml = readFileSync(join(process.cwd(), 'e2e/fixtures/coverage-valid.bpmn'), 'utf8');
    const { graph } = await importBpmnXml(xml, 'coverage-valid.bpmn');
    const set = buildScenarios(graph, {}, {}, trEn, opts);
    const exc = set.scenarios.filter((s) => s.group === 'exception');
    expect(exc.length).toBeGreaterThan(0);
    for (const s of exc) {
      expect(s.scenes.some((x) => x.kind === 'exception')).toBe(true);
      expect(s.question).toBeTruthy();
    }
  });
});

const loadFixture = async (file: string) => {
  const { graph } = await importBpmnXml(readFileSync(join(process.cwd(), file), 'utf8'), file);
  return graph;
};

describe('subprocess, link and multi-instance scenes', () => {
  it('frames the steps inside a subprocess between an enter and a leave scene', async () => {
    const set = buildScenarios(
      await loadFixture('e2e/fixtures/nested-boundary.bpmn'),
      {},
      {},
      trEn,
      opts
    );
    const main = set.scenarios[0].scenes;
    const kinds = main.map((s) => s.kind);
    expect(kinds.indexOf('enter')).toBeLessThan(kinds.indexOf('leave'));
    const inner = main.find((s) => s.elId === 'check');
    expect(inner?.frameId).toBe('review');
    expect(main.find((s) => s.kind === 'enter')?.innerCount).toBe(3);
    expect(main.find((s) => s.elId === 'end')?.frameId).toBeUndefined();
  });

  it('turns a link throw and catch pair into one jump scene', async () => {
    const set = buildScenarios(await loadFixture('src/lib/fixtures/link.bpmn'), {}, {}, trEn, opts);
    const jump = set.scenarios[0].scenes.find((s) => s.kind === 'jump');
    expect(jump?.jump).toEqual({ from: 'throw1', to: 'catch1', name: 'LINK_A' });
    expect(jump?.hl).toEqual(['throw1', 'catch1']);
    expect(set.unreached).toEqual([]);
  });

  it('tells how a multi-instance task repeats and keeps a standard loop plain', async () => {
    const xml = `<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d" targetNamespace="x"><bpmn:process id="p"><bpmn:startEvent id="s"/><bpmn:serviceTask id="m" name="Notify"><bpmn:multiInstanceLoopCharacteristics isSequential="true"><bpmn:loopCardinality>3</bpmn:loopCardinality></bpmn:multiInstanceLoopCharacteristics></bpmn:serviceTask><bpmn:task id="l" name="Retry"><bpmn:standardLoopCharacteristics/></bpmn:task><bpmn:endEvent id="e"/><bpmn:sequenceFlow id="a" sourceRef="s" targetRef="m"/><bpmn:sequenceFlow id="b" sourceRef="m" targetRef="l"/><bpmn:sequenceFlow id="c" sourceRef="l" targetRef="e"/></bpmn:process></bpmn:definitions>`;
    const { graph } = await importBpmnXml(xml, 'multi.bpmn');
    const scenes = buildScenarios(graph, {}, {}, trEn, opts).scenarios[0].scenes;
    const multi = scenes.find((s) => s.elId === 'm');
    expect(multi?.multi).toEqual({ mode: 'sequential' });
    expect(multi?.chips.map((c) => c.k)).toContain('Times');
    expect(scenes.find((s) => s.elId === 'l')?.multi).toBeUndefined();
  });

  it('keeps every new scene sane: duration, caption and lit ids that exist', async () => {
    for (const file of [
      'e2e/fixtures/nested-boundary.bpmn',
      'e2e/fixtures/event-subprocess.bpmn',
      'e2e/fixtures/transaction.bpmn',
      'src/lib/fixtures/link.bpmn',
    ]) {
      const graph = await loadFixture(file);
      const ids = new Set(graph.elements.map((e) => e.id));
      for (const sc of buildScenarios(graph, {}, {}, trEn, opts).scenarios)
        for (const scene of sc.scenes) {
          expect(scene.dur, scene.id).toBeGreaterThan(0);
          expect(scene.caption.trim(), scene.id).not.toBe('');
          for (const h of scene.hl) expect(ids.has(h), `${scene.id} ${h}`).toBe(true);
        }
    }
  });
});

const gateway = (n: number) => {
  const branches = Array.from({ length: n }, (_, i) => i + 1);
  return `<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d" targetNamespace="x"><bpmn:process id="p"><bpmn:startEvent id="s"/><bpmn:parallelGateway id="g"/>${branches
    .map((i) => `<bpmn:task id="t${i}" name="Task ${i}"/>`)
    .join(
      ''
    )}<bpmn:parallelGateway id="j"/><bpmn:endEvent id="e"/><bpmn:sequenceFlow id="f0" sourceRef="s" targetRef="g"/>${branches
    .map(
      (i) =>
        `<bpmn:sequenceFlow id="a${i}" sourceRef="g" targetRef="t${i}"/><bpmn:sequenceFlow id="b${i}" sourceRef="t${i}" targetRef="j"/>`
    )
    .join(
      ''
    )}<bpmn:sequenceFlow id="fe" sourceRef="j" targetRef="e"/></bpmn:process></bpmn:definitions>`;
};

describe('card caps and cue timing', () => {
  const withForm = buildScenarios(onboarding, { task_collect: collectForm }, {}, trEn, opts)
    .scenarios[0];

  it('shows at most the cap of tracks and counts what is shown in the subtitle, caption and dings', async () => {
    const { graph } = await importBpmnXml(gateway(6), 'six.bpmn');
    const scene = buildScenarios(graph, {}, {}, trEn, opts).scenarios[0].scenes.find(
      (s) => s.kind === 'parallel'
    )!;
    expect(scene.tracks).toHaveLength(MAX_TRACKS);
    expect(scene.moreTracks).toBe(2);
    expect(scene.subtitle).toBe(`${MAX_TRACKS} paths run together`);
    expect(scene.caption).toContain(`${MAX_TRACKS} tasks run at the same time`);
    expect(scene.cues.filter((c) => c.kind === 'ding')).toHaveLength(MAX_TRACKS);
  });

  it('plays a form whose fields are all hidden by its rules as a plain step', () => {
    const hidden = createFormSpec('task_collect', {
      fields: [
        {
          id: 'a',
          origin: 'user',
          key: 'a',
          kind: 'text',
          label: 'A',
          showIf: { field: 'b', op: 'eq', value: 'zz-never' },
        },
        {
          id: 'b',
          origin: 'user',
          key: 'b',
          kind: 'text',
          label: 'B',
          showIf: { field: 'a', op: 'eq', value: 'zz-never' },
        },
      ],
    });
    const scenes = buildScenarios(onboarding, { task_collect: hidden }, {}, trEn, opts).scenarios[0]
      .scenes;
    const scene = scenes.find((s) => s.elId === 'task_collect')!;
    expect(scene.kind).toBe('auto');
    expect(scene.formFields).toBeUndefined();
  });

  it('puts the pop cue of each form field where the renderer starts that field', () => {
    const scene = withForm.scenes.find((s) => s.kind === 'form')!;
    const pops = scene.cues.filter((c) => c.kind === 'pop').map((c) => c.t);
    expect(pops).toHaveLength(scene.formFields!.length);
    pops.forEach((t, k) => expect(t).toBeCloseTo(FORM_START + k * FORM_STEP + FORM_POP_LAG, 6));
  });

  it('starts the whoosh of a travelling envelope when the renderer sends it', () => {
    const msg = buildScenarios(onboarding, {}, {}, trEn, opts).scenarios.find(
      (s) => s.group === 'messages'
    )!;
    for (const scene of msg.scenes.filter((s) => s.kind === 'message'))
      expect(scene.cues.find((c) => c.d)?.t).toBe(0.6);
  });
});

describe('end outcome and unnamed peers', () => {
  const end = (name: string, eventDefinition?: string) => ({ type: 'bpmn:EndEvent', name, eventDefinition }) as unknown as El;

  it('takes the outcome from the event definition, whatever the language', () => {
    for (const d of ['error', 'escalation', 'terminate'])
      expect(endOutcome(end('Selesai', d))).toBe('fail');
    expect(endOutcome(end('完了', 'error'))).toBe('fail');
  });

  it('treats a cancel end as an expected path, not a failure', () => {
    expect(endOutcome(end('Trip cancelled by design', 'cancel'))).toBe('ok');
  });

  it('falls back to the name only for a plain end', () => {
    expect(endOutcome(end('Rejected'))).toBe('fail');
    expect(endOutcome(end('Done'))).toBe('ok');
  });

  it('never shows a raw id for an unnamed peer', () => {
    const ix = {
      els: new Map([['t1', { id: 't1', type: 'bpmn:Task', name: '' }]]),
      nameOf: (id: string) => (id === 'p1' ? 'Customer' : id),
    } as unknown as GraphIndex;
    expect(peerName(ix, 'p1', trEn)).toBe('Customer');
    expect(peerName(ix, 'pool_9', trEn)).toBe('another party');
    expect(peerName(ix, 't1', trEn)).not.toContain('t1');
  });
});
