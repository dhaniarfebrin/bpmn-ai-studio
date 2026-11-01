import { beforeEach, describe, expect, it } from 'vitest';
import { clearDiagnostics, getDiagnostics } from './diagnostics';
import { scrubInternal, scrubReply } from './disclosure';
import { PRODUCT_FACTS } from './productFacts';

describe('scrubInternal', () => {
  it('replaces the internal graph name, the one from the screenshot', () => {
    const out = scrubInternal('Fakta itu tidak ada di RichGraph ini, jadi saya tidak bisa memastikannya.');
    expect(out.text).toBe('Fakta itu tidak ada di diagram ini, jadi saya tidak bisa memastikannya.');
    expect(out.hits).toEqual(['RichGraph']);
  });

  it('catches case and schema variants', () => {
    expect(scrubInternal('the richgraph schema says').text).toBe('the diagram says');
    expect(scrubInternal('Rich Graph').text).toBe('diagram');
  });

  it('replaces block tags in both bracket styles', () => {
    expect(scrubInternal('See [STATE] and (HISTORY) for your [REQ].').text).toBe(
      'See the diagram and the conversation for your your request.',
    );
  });

  it('replaces field names with plain words', () => {
    const out = scrubInternal('Set laneId, subprocessId, attachedTo, editHistory and originalPrompt; see attributes.custom.');
    expect(out.text).toBe(
      'Set lane, subprocess, attached element, edit history and original request; see custom properties.',
    );
    expect(out.hits).toHaveLength(6);
  });

  it('replaces the remaining internal markers', () => {
    expect(scrubInternal('needsFullGraph via stripForEdit').text).toBe('a larger change via the app');
    expect(scrubInternal('bpmnStudio.placeholder').text).toBe('placeholder');
  });

  it('turns QNames into readable type names and drops backticks around them', () => {
    expect(scrubInternal('It is a `bpmn:BusinessRuleTask` next to bpmn:ExclusiveGateway.').text).toBe(
      'It is a Business Rule Task next to Exclusive Gateway.',
    );
    expect(scrubInternal('bpmn:SubProcess, bpmn:AdHocSubProcess, bpmn:Task, bpmn:serviceTask').text).toBe(
      'Subprocess, Ad-hoc Subprocess, Task, Service Task',
    );
    expect(scrubInternal('bpmn:DataStoreReference').hits).toEqual(['bpmn:DataStoreReference']);
  });

  it('leaves legitimate words alone', () => {
    for (const text of [
      'The backup is a JSON file with every diagram.',
      'BPMN 2.0 is an XML standard; DMN is another.',
      'The Lane named Sales hands over to Finance.',
      'Use a Business Rule Task, a Service Task or a Subprocess.',
      'Graph theory has nothing to do with it, but a rich flow of steps does.',
      'schema, state, history, request and question as plain words.',
    ]) {
      const out = scrubInternal(text);
      expect(out.text).toBe(text);
    }
    expect(scrubInternal('The backup is a JSON file.').hits).toEqual([]);
  });

  it('keeps a term that is the name of something in the diagram', () => {
    const out = scrubInternal('The lane laneId hands over to RichGraph.', ['laneId']);
    expect(out.text).toBe('The lane laneId hands over to diagram.');
    expect(out.hits).toEqual(['RichGraph']);
    expect(scrubInternal('Step bpmn:Task', ['bpmn:Task']).text).toBe('Step bpmn:Task');
  });

  it('is idempotent', () => {
    const once = scrubInternal('RichGraph [STATE] laneId `bpmn:UserTask`').text;
    expect(scrubInternal(once)).toEqual({ text: once, hits: [] });
  });

  it('finds no internal term in the product sheet the model answers from', () => {
    expect(scrubInternal(PRODUCT_FACTS).hits).toEqual([]);
  });
});

describe('scrubReply', () => {
  beforeEach(() => clearDiagnostics());

  it('records a diagnostic with the terms it replaced', () => {
    expect(scrubReply('RichGraph [STATE]')).toBe('diagram the diagram');
    const entry = getDiagnostics().at(-1);
    expect(entry).toMatchObject({ level: 'info', message: 'Internal term filtered', detail: 'RichGraph, [STATE]' });
  });

  it('records nothing for clean text', () => {
    expect(scrubReply('All good.')).toBe('All good.');
    expect(getDiagnostics()).toEqual([]);
  });
});
