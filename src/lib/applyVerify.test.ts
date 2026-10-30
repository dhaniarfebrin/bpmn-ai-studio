/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FORCE_FULL_IMPORT_KEY, incrementalApplyEnabled, semanticMismatches } from './applyVerify';
import { decorate } from './bpmnDecorate';
import { importBpmnXml } from './bpmnImport';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import { richGraphToRenderGraph } from './richGraphToRender';

const dirs = ['src/lib/fixtures', 'e2e/fixtures'];
const fixtures = dirs.flatMap((dir) =>
  readdirSync(dir)
    .filter((name) => name.endsWith('.bpmn'))
    .map((name) => join(dir, name)),
);

describe('applyVerify', () => {
  afterEach(() => localStorage.removeItem(FORCE_FULL_IMPORT_KEY));

  it('round-trips every fixture without mismatches', async () => {
    expect(fixtures.length).toBeGreaterThan(0);
    for (const file of fixtures) {
      const { graph: g } = await importBpmnXml(readFileSync(file, 'utf8'), file);
      // The same two steps the app takes: render, then write the engine data the renderer leaves out.
      const rendered = graphToXml(richGraphToRenderGraph(normalizeRichGraph(g).graph));
      const { xml } = await decorate(rendered, normalizeRichGraph(g).graph);
      expect({ file, mismatches: await semanticMismatches(xml, g) }).toEqual({
        file,
        mismatches: [],
      });
    }
  });

  it('reports a renamed element', async () => {
    const { graph: g } = await importBpmnXml(
      readFileSync('e2e/fixtures/coverage-valid.bpmn', 'utf8'),
    );
    const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(g).graph));
    const task = g.elements.find((e) => e.type.endsWith('Task'));
    expect(task).toBeDefined();
    const target = { ...g, elements: g.elements.map((e) => (e === task ? { ...e, name: `${e.name} renamed` } : e)) };
    expect(await semanticMismatches(xml, target)).toContain(`update-element ${task!.id}`);
  });

  it('ignores the name of a text annotation, which XML cannot carry', async () => {
    const { graph: g } = await importBpmnXml(readFileSync('e2e/fixtures/coverage-valid.bpmn', 'utf8'));
    const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(g).graph));
    const note = { id: 'note_new', type: 'bpmn:TextAnnotation' as const, name: 'Note', text: 'Manual note' };
    const target = {
      ...g,
      elements: [...g.elements, note],
      flows: [...g.flows, { id: 'assoc_note', from: g.elements[0].id, to: 'note_new', kind: 'association' as const }],
    };
    const withNote = graphToXml(richGraphToRenderGraph(normalizeRichGraph(target).graph));
    expect(xml).not.toBe(withNote);
    expect(await semanticMismatches(withNote, target)).toEqual([]);
  });

  it('treats an omitted testBefore as the BPMN default false', async () => {
    const { graph: g } = await importBpmnXml(readFileSync('e2e/fixtures/coverage-valid.bpmn', 'utf8'));
    const task = g.elements.find((e) => e.type.endsWith('Task'))!;
    const target = {
      ...g,
      elements: g.elements.map((e) => (e === task ? { ...e, loop: { type: 'standard' as const } } : e)),
    };
    const xml = graphToXml(richGraphToRenderGraph(normalizeRichGraph(target).graph));
    expect(await semanticMismatches(xml, target)).toEqual([]);
  });

  it('honours the kill switch', () => {
    expect(incrementalApplyEnabled()).toBe(true);
    localStorage.setItem(FORCE_FULL_IMPORT_KEY, '1');
    expect(incrementalApplyEnabled()).toBe(false);
  });
});
