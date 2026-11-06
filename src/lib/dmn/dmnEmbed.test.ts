import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importBpmnXml } from '../bpmnImport';
import { embedDecisions, extractDecisions } from './dmnEmbed';

const fixture = (p: string) => readFileSync(join(process.cwd(), 'src/lib/fixtures/camunda', p), 'utf8');
const dmn = fixture('dmn/dinner-decisions.dmn');
const files = {
  'Camunda 7': 'c7/order-handling.bpmn',
  'Camunda 8': 'c8/business-rule-called-decision.bpmn',
};

describe('dmnEmbed', () => {
  for (const [label, path] of Object.entries(files)) {
    it(`round trips in a ${label} file and the importer still reads it`, async () => {
      const bpmn = fixture(path);
      const embedded = embedDecisions(bpmn, dmn);
      expect(embedded).toContain('studio:decisions');
      expect(extractDecisions(embedded)).toBe(dmn.trim());
      const before = await importBpmnXml(bpmn, 'a.bpmn');
      const after = await importBpmnXml(embedded, 'a.bpmn');
      expect(after.graph.elements.length).toBe(before.graph.elements.length);
      expect(after.skipped).toEqual(before.skipped);
      expect(after.warnings).toEqual(before.warnings);
      // The decisions live in dmnStorage; a copy in the graph would bloat it and every snapshot.
      expect({ ...after.graph, meta: null }).toEqual({ ...before.graph, meta: null });
    });
  }

  it('keeps a payload that contains the CDATA end marker', () => {
    const tricky = dmn.replace('</definitions>', '<!-- a ]]> b ]]]]> --></definitions>');
    expect(extractDecisions(embedDecisions(fixture('c7/order-handling.bpmn'), tricky))).toBe(tricky.trim());
  });

  it('replaces an earlier carrier instead of adding a second', () => {
    const once = embedDecisions(fixture('c7/order-handling.bpmn'), dmn);
    const twice = embedDecisions(once, dmn);
    expect(twice.match(/<studio:decisions/g)).toHaveLength(1);
  });

  it('returns null when the file has no element', () => {
    expect(extractDecisions(fixture('c7/order-handling.bpmn'))).toBeNull();
  });

  it('does not throw on malformed XML', () => {
    expect(embedDecisions('<not xml', dmn)).toBe('<not xml');
    expect(extractDecisions('<decisions <')).toBeNull();
  });

  it('leaves the XML alone when the DMN is not a DMN', () => {
    const bpmn = fixture('c7/order-handling.bpmn');
    expect(embedDecisions(bpmn, 'hello')).toBe(bpmn);
  });

  it('removes a copy the file came with when the diagram has no decisions', () => {
    const bpmn = fixture('c7/order-handling.bpmn');
    const out = embedDecisions(embedDecisions(bpmn, dmn), null);
    expect(extractDecisions(out)).toBeNull();
    expect(out).not.toContain('studio:decisions');
  });

  it('leaves a file without a copy untouched when there are no decisions', () => {
    const bpmn = fixture('c7/order-handling.bpmn');
    expect(embedDecisions(bpmn, null)).toBe(bpmn);
  });

  it('removes copies from every process, not only the first', () => {
    const shell = '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D"><bpmn:process id="P2" /></bpmn:definitions>';
    const second = /<bpmn:process id="P2">[\s\S]*<\/bpmn:process>/.exec(embedDecisions(shell, dmn))?.[0] ?? '';
    expect(second).toContain('studio:decisions');
    const bpmn = fixture('c7/order-handling.bpmn').replace('</bpmn:process>', () => `</bpmn:process>${second}`);
    expect(extractDecisions(bpmn)).not.toBeNull();
    expect(embedDecisions(bpmn, null)).not.toContain('studio:decisions');
    expect(embedDecisions(bpmn, dmn).match(/<studio:decisions/g)).toHaveLength(1);
  });
});
