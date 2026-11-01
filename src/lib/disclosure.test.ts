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

  it('replaces the selection tag in both bracket styles', () => {
    expect(scrubInternal('Based on [SELECTION] and (selection) I changed it.').text).toBe(
      'Based on your selection and your selection I changed it.',
    );
  });

  it('replaces the screen and forms tags in both bracket styles', () => {
    expect(scrubInternal('From [SCREEN] and (forms) I read it.').text).toBe(
      'From the screen and the forms I read it.',
    );
  });

  it('replaces the decision tags, in square brackets only', () => {
    expect(scrubInternal('From [DMN], [VARIABLES], [ problems ], ［Decisions］ and [CONTEXT] I read it.').text).toBe(
      'From the decisions, the process variables, the checks, the decisions and the screen I read it.',
    );
    for (const text of ['Decision Model and Notation (DMN) is a standard.', 'Fix the (problems) and the (decisions) you meet.', 'A DMN table has variables.']) {
      expect(scrubInternal(text).text).toBe(text);
    }
  });

  it('replaces the form tag, in square brackets only', () => {
    expect(scrubInternal('From [FORM], [ form ] and ［Form］ I read it.').text).toBe('From the form, the form and the form I read it.');
    expect(scrubInternal('Fill the (form) and open the form.').text).toBe('Fill the (form) and open the form.');
  });

  it('replaces the form op names and showIf with plain words', () => {
    expect(scrubInternal('I used addField, updateField, changeKind, removeField, moveField, setCondition and updateForm with showIf.').text).toBe(
      'I used add field, update field, change kind, remove field, move field, set condition and update form with show only when.',
    );
    expect(scrubInternal('addField').hits).toEqual(['addField']);
  });

  it('leaves ordinary words about fields and forms alone', () => {
    for (const text of ['Add a field, update the field, change the kind, move it and set a condition.', 'Update the form and show it only when needed.']) {
      expect(scrubInternal(text).text).toBe(text);
    }
  });

  it('keeps a form op word that is part of a field label', () => {
    expect(scrubInternal('The addField label stays.', ['addField label']).text).toBe('The addField label stays.');
  });

  it('turns the decision steps tag into words', () => {
    expect(scrubInternal('I used [DECISION STEPS] and [ decision  steps ].').text).toBe('I used the decisions and the decisions.');
  });

  it('replaces op names and their fields with plain words', () => {
    expect(scrubInternal('I used addRule, updateRule and setHitPolicy; see decisionId, requiredId and hitPolicy.').text).toBe(
      'I used add rule, update rule and set hit policy; see decision, required item and hit policy.',
    );
    expect(scrubInternal('removeInputData then addRequirement and moveRule').text).toBe('remove input data then add requirement and move rule');
    expect(scrubInternal('addRule').hits).toEqual(['addRule']);
  });

  it('leaves ordinary words about rules and decisions alone', () => {
    for (const text of ['Add a rule, update the rule, remove the input and set the hit policy.', 'The decision has an input, an output and a rule.', 'clarify and unsupported are plain words']) {
      expect(scrubInternal(text).text).toBe(text);
    }
  });

  it('keeps an op word that is part of a decision name', () => {
    expect(scrubInternal('The decision addRule check says no.', ['addRule check']).text).toBe('The decision addRule check says no.');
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

describe('scrubInternal evasion and code', () => {
  it.each(['RICHGRAPH', 'Richgraph', 'rich graph', 'Rich-Graph', 'rich_graph', 'Rich**Graph', 'Rich\u200bGraph', 'RichGraph schema'])(
    'replaces the spelling %j',
    (spelling) => {
      expect(scrubInternal(`in the ${spelling} here`).text).toBe('in the diagram here');
    },
  );

  it.each(['[state]', '[ STATE ]', '(State)', '［STATE］'])('replaces the tag %j', (tag) => {
    expect(scrubInternal(`see ${tag} now`).text).toBe('see the diagram now');
  });

  it('keeps QNames inside XML snippets and fenced blocks', () => {
    const xml = '<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${x}</bpmn:conditionExpression>';
    expect(scrubInternal(xml)).toEqual({ text: xml, hits: [] });
    const fenced = 'Use:\n```xml\n<bpmn:task id="a" type="bpmn:Task"/>\n```\nand a bpmn:UserTask in prose.';
    expect(scrubInternal(fenced).text).toBe('Use:\n```xml\n<bpmn:task id="a" type="bpmn:Task"/>\n```\nand a User Task in prose.');
    expect(scrubInternal('as `<bpmn:serviceTask id="x"/>` shows').text).toBe('as `<bpmn:serviceTask id="x"/>` shows');
  });

  it('still rewrites a QName in a plain backtick span in prose', () => {
    expect(scrubInternal('a `bpmn:BusinessRuleTask` here').text).toBe('a Business Rule Task here');
  });

  it('keeps a term that is part of a name the user wrote', () => {
    expect(scrubInternal('The step Purchase (REQUEST) comes next.', ['Purchase (REQUEST)'])).toEqual({
      text: 'The step Purchase (REQUEST) comes next.',
      hits: [],
    });
    expect(scrubInternal('Note: see [STATE] first.', ['Note: see [STATE] first, then go on']).hits).toEqual([]);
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
