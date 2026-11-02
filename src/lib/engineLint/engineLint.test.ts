import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildDiagramXml } from '@/features/bpmn/canvasSync';
import { getTemplate, listTemplates } from '@/features/chat/templates';
import { createModdle, detectTarget, type ExecutionTarget } from '../bpmnModdle';
import { fillPlaceholders } from '../enginePlaceholders';
import { withTarget } from '../engineTarget';
import { RichGraph } from '../richGraphSchema';
import coverageJson from '../fixtures/smoke/engine-coverage.json';
import partialC7 from '../fixtures/smoke/partial-c7.bpmn?raw';
import partialC8 from '../fixtures/smoke/partial-c8.bpmn?raw';
import { lintDefinitions, type EngineIssue } from './engineLint';

const NS =
  'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:modeler="http://camunda.org/schema/modeler/1.0" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0"';

const doc = (target: 'c7' | 'c8', body: string, version = target === 'c8' ? '8.6.0' : '7.20.0') =>
  `<bpmn:definitions ${NS} id="d" modeler:executionPlatform="${target === 'c8' ? 'Camunda Cloud' : 'Camunda Platform'}" modeler:executionPlatformVersion="${version}">${body}</bpmn:definitions>`;

const proc = (inner: string, attrs = 'isExecutable="true"') => `<bpmn:process id="P" ${attrs}>${inner}</bpmn:process>`;

async function lintXml(xml: string, target: ExecutionTarget = detectTarget(xml)): Promise<EngineIssue[]> {
  const { rootElement } = await createModdle(target).fromXML(xml);
  return lintDefinitions(rootElement, target);
}

const c8 = (inner: string, version?: string) => lintXml(doc('c8', proc(inner), version), 'c8');
// The C7 plugin rule (history time to live) is not what these cases are about.
const c7 = async (inner: string) => (await lintXml(doc('c7', proc(inner, 'isExecutable="true" camunda:historyTimeToLive="P1D"')), 'c7'));
const summary = (issues: EngineIssue[]) => issues.map((i) => `${i.severity} ${i.elementId} ${i.code} ${i.entryIds.join('|')}`);

describe('plain BPMN', () => {
  it('has no engine to check against', async () => {
    const xml = `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d">${proc('<bpmn:serviceTask id="s" />')}</bpmn:definitions>`;
    expect(await lintXml(xml, 'none')).toEqual([]);
  });
});

const baseline = JSON.parse(readFileSync(join(process.cwd(), 'src/lib/__snapshots__/bpmnLint.baseline.json'), 'utf8')) as Record<string, { source: Record<string, number> }>;
const fixtures = Object.entries({
  ...import.meta.glob<string>('../fixtures/camunda/c7/*.bpmn', { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob<string>('../fixtures/camunda/c8/*.bpmn', { query: '?raw', import: 'default', eager: true }),
}).map(([path, xml]) => [path.replace('../fixtures/camunda/', ''), xml] as const);

describe('Camunda fixtures', () => {
  it('finds the fixtures', () => {
    expect(fixtures.length).toBeGreaterThan(20);
  });

  // The camunda-compat reports of the plan config set are the ones the validate script records.
  it.each(fixtures)('%s: the camunda-compat issues are the recorded ones, ours add none', async (name, xml) => {
    const issues = await lintXml(xml);
    const counts: Record<string, number> = {};
    for (const issue of issues.filter((i) => i.rule.startsWith('camunda-compat/'))) {
      const key = `${issue.rule} [${issue.severity}]`;
      counts[key] = (counts[key] ?? 0) + 1;
    }
    const recorded = Object.fromEntries(Object.entries(baseline[name].source).filter(([key]) => key.startsWith('camunda-compat/')));
    expect(counts).toEqual(recorded);
    expect(issues.filter((i) => i.rule.startsWith('c7/'))).toEqual([]);
  });

  it('lints the largest fixture within the budget', async () => {
    const xml = fixtures.find(([name]) => name === 'c8/properties-provider.bpmn')?.[1] as string;
    await lintXml(xml); // loads the rules
    const start = performance.now();
    await lintXml(xml);
    expect(performance.now() - start).toBeLessThan(150);
  });
});

describe('placeholder-filled diagrams', () => {
  const templates = listTemplates('en').map(({ id }) => id);

  describe.each(['c7', 'c8'] as const)('%s', (target) => {
    it.each(templates)('template %s has no issue, not even a warning', async (id) => {
      const { xml } = await buildDiagramXml(fillPlaceholders(withTarget(getTemplate(id, 'en'), target)).graph);
      expect(summary(await lintXml(xml, target))).toEqual([]);
    });

    it('the smoke coverage diagram has no error once filled', async () => {
      const { xml } = await buildDiagramXml(fillPlaceholders(withTarget(RichGraph.parse(coverageJson), target)).graph);
      expect((await lintXml(xml, target)).filter((i) => i.severity === 'error')).toEqual([]);
    });
  });

  it.each([
    ['c7', partialC7],
    ['c8', partialC8],
  ] as const)('the partial %s smoke diagram has no error once filled', async (target, xml) => {
    const { graph } = await (await import('../bpmnImport')).importBpmnXml(xml, `partial-${target}`);
    const built = await buildDiagramXml(fillPlaceholders(graph).graph);
    expect((await lintXml(built.xml, target)).filter((i) => i.severity === 'error')).toEqual([]);
  });
});

describe('camunda-compat reports as issues', () => {
  it('carries the element, entry ids, severity, rule, message and params', async () => {
    const issues = await c8('<bpmn:serviceTask id="s" name="Charge card" />');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      elementId: 's',
      entryIds: ['taskDefinitionType'],
      code: 'camunda.extensionElementRequired',
      severity: 'error',
      rule: 'camunda-compat/implementation',
      params: { element: 'Charge card', elementType: 'bpmn:ServiceTask', requiredExtensionElement: 'zeebe:TaskDefinition' },
    });
    expect(issues[0].message).toContain('zeebe:TaskDefinition');
  });

  it('names an unnamed element by its id and lists errors before warnings', async () => {
    const issues = await c8('<bpmn:userTask id="u" /><bpmn:serviceTask id="s" />');
    expect(issues.map((i) => i.severity)).toEqual(['error', 'warn', 'warn']);
    expect(issues.find((i) => i.elementId === 's')?.params.element).toBe('s');
  });

  it('maps duplicate headers, FEEL errors and form definitions to the panel entries', async () => {
    const issues = await c8(`
      <bpmn:userTask id="u1"><bpmn:extensionElements><zeebe:userTask /><zeebe:formDefinition /><zeebe:assignmentDefinition assignee="=(" /></bpmn:extensionElements></bpmn:userTask>
      <bpmn:userTask id="u2"><bpmn:extensionElements><zeebe:userTask /><zeebe:formDefinition formId="" /></bpmn:extensionElements></bpmn:userTask>
      <bpmn:userTask id="u3"><bpmn:extensionElements><zeebe:userTask /><zeebe:formDefinition externalReference="" /></bpmn:extensionElements></bpmn:userTask>
      <bpmn:serviceTask id="h"><bpmn:extensionElements><zeebe:taskDefinition type="x" /><zeebe:taskHeaders><zeebe:header key="a" value="1" /><zeebe:header key="a" value="2" /></zeebe:taskHeaders></bpmn:extensionElements></bpmn:serviceTask>`);
    expect(summary(issues).sort()).toEqual(
      [
        'error h camunda.propertyValueDuplicated h-header-0-key|h-header-1-key',
        // The gaps found by the spike: a missing form property points at the form type, an empty one at its own field.
        'error u1 camunda.propertyRequired formType',
        'error u2 camunda.propertyRequired formId',
        'error u3 camunda.propertyRequired externalReference',
        'error u1 camunda.feelExpressionInvalid assignmentDefinitionAssignee',
      ].sort(),
    );
  });

  it('points a user task without a Camunda user task or a form at their panel fields', async () => {
    const issues = await c8('<bpmn:userTask id="u" name="Approve" />');
    expect(summary(issues).sort()).toEqual(
      ['warn u camunda.extensionElementRequired formType', 'warn u camunda.extensionElementRequired userTaskImplementation'].sort(),
    );
  });

  it('leaves a report without a field in the list only', async () => {
    const issues = await c8(
      '<bpmn:task id="t" /><bpmn:serviceTask id="s"><bpmn:extensionElements><zeebe:taskDefinition type="x" /></bpmn:extensionElements></bpmn:serviceTask><bpmn:boundaryEvent id="b" attachedToRef="t"><bpmn:escalationEventDefinition id="e" /></bpmn:boundaryEvent>',
    );
    expect(issues.find((i) => i.rule === 'camunda-compat/escalation-boundary-event-attached-to-ref')?.entryIds).toEqual([]);
  });

  it('puts an issue of a pool process on the participant the panel shows', async () => {
    const xml = doc(
      'c7',
      `<bpmn:collaboration id="C"><bpmn:participant id="Pool" processRef="P" /></bpmn:collaboration>${proc('<bpmn:task id="t" />')}`,
    );
    const issues = await lintXml(xml, 'c7');
    expect(summary(issues)).toEqual(['info Pool camunda.propertyRequired historyTimeToLive']);
  });

  it('prefixes list entries with the participant id too', async () => {
    const xml = doc(
      'c8',
      `<bpmn:collaboration id="C"><bpmn:participant id="Pool" processRef="P" /></bpmn:collaboration>${proc(
        '<bpmn:serviceTask id="s"><bpmn:extensionElements><zeebe:taskDefinition type="x" /><zeebe:ioMapping><zeebe:input source="=a" target="1x" /></zeebe:ioMapping></bpmn:extensionElements></bpmn:serviceTask>',
      )}`,
    );
    const issues = await lintXml(xml, 'c8');
    expect(issues.map((i) => i.entryIds)).toContainEqual(['s-input-0-target']);
  });

  it('uses the declared engine version: an embedded start form is deprecated from 8.9', async () => {
    const start =
      '<bpmn:startEvent id="s"><bpmn:extensionElements><zeebe:formDefinition formKey="camunda-forms:bpmn:f1" /></bpmn:extensionElements></bpmn:startEvent>';
    const rules = async (version: string) => (await c8(start, version)).map((i) => i.rule);
    expect(await rules('8.6.0')).not.toContain('camunda-compat/start-event-form-embedded');
    expect(await rules('8.9.0')).toContain('camunda-compat/start-event-form-embedded');
    // A version below the owner minimum is checked as 8.6; a newer one than the bundle has, as the newest it has.
    expect(await rules('8.0.0')).not.toContain('camunda-compat/start-event-form-embedded');
    expect(await rules('8.20.0')).toContain('camunda-compat/start-event-form-embedded');
    const deprecated = (await c8(start, '8.9.0')).find((i) => i.rule === 'camunda-compat/start-event-form-embedded');
    expect(deprecated).toMatchObject({ severity: 'warn', code: 'camunda.propertyDeprecated', entryIds: ['formType'] });
  });
});

describe('Camunda 7 rules', () => {
  it('a service, send or business rule task needs an implementation', async () => {
    const issues = await c7(
      '<bpmn:serviceTask id="a" name="A" /><bpmn:sendTask id="b" /><bpmn:businessRuleTask id="c" />' +
        '<bpmn:serviceTask id="ok1" camunda:class="x.Y" /><bpmn:serviceTask id="ok2" camunda:expression="${x}" /><bpmn:serviceTask id="ok3" camunda:delegateExpression="${d}" />' +
        '<bpmn:serviceTask id="ok4" camunda:type="external" camunda:topic="t" /><bpmn:businessRuleTask id="ok5" camunda:decisionRef="d" />' +
        '<bpmn:serviceTask id="ok6"><bpmn:extensionElements><camunda:connector><camunda:connectorId>http</camunda:connectorId></camunda:connector></bpmn:extensionElements></bpmn:serviceTask>',
    );
    expect(summary(issues)).toEqual([
      'error a c7.implementationRequired implementationType',
      'error b c7.implementationRequired implementationType',
      'error c c7.implementationRequired implementationType',
    ]);
    expect(issues[0]).toMatchObject({ rule: 'c7/implementationRequired', params: { element: 'A' } });
  });

  it('a blank implementation attribute does not count', async () => {
    expect(summary(await c7('<bpmn:serviceTask id="a" camunda:class="  " />'))).toEqual(['error a c7.implementationRequired implementationType']);
  });

  it('an external task needs a topic', async () => {
    const issues = await c7('<bpmn:serviceTask id="a" camunda:type="external" /><bpmn:serviceTask id="b" camunda:type="external" camunda:topic=" " />');
    expect(summary(issues)).toEqual(['error a c7.externalTopicRequired externalTopic', 'error b c7.externalTopicRequired externalTopic']);
  });

  it('a call activity needs a called element or a case', async () => {
    const issues = await c7(
      '<bpmn:callActivity id="a" /><bpmn:callActivity id="b" calledElement="" /><bpmn:callActivity id="ok1" calledElement="Other" /><bpmn:callActivity id="ok2" camunda:caseRef="c" />',
    );
    expect(summary(issues)).toEqual([
      // The panel shows the called element field only once the attribute exists.
      'error a c7.calledElementRequired calledElementType',
      'error b c7.calledElementRequired calledElement',
    ]);
  });

  describe('timers', () => {
    const timer = (body: string) => `<bpmn:intermediateCatchEvent id="t"><bpmn:timerEventDefinition id="td">${body}</bpmn:timerEventDefinition></bpmn:intermediateCatchEvent>`;
    const tag = (name: string, value: string) => `<bpmn:${name} xsi:type="bpmn:tFormalExpression" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${value}</bpmn:${name}>`;

    it.each([
      ['timeDuration', 'PT5M'],
      ['timeDuration', 'P1DT2H30M'],
      ['timeDuration', 'P2W'],
      ['timeDuration', '${delay}'],
      ['timeDate', '2030-01-01T10:00:00Z'],
      ['timeDate', '2030-01-01T10:00:00'],
      ['timeDate', '#{due}'],
      ['timeCycle', 'R3/PT10M'],
      ['timeCycle', 'R/PT10M'],
      ['timeCycle', 'R2/2030-01-01T10:00:00Z/PT1H'],
      ['timeCycle', '0 0 9 * * ?'],
      ['timeCycle', '0 0 9 * * ? 2030'],
    ])('%s %s is readable', async (name, value) => {
      expect(await c7(timer(tag(name, value)))).toEqual([]);
    });

    it.each([
      ['timeDuration', '5 minutes'],
      ['timeDuration', 'PT'],
      ['timeDuration', 'P'],
      ['timeDate', 'tomorrow'],
      ['timeDate', '2030-01-01'],
      ['timeCycle', 'every day'],
      ['timeCycle', 'R3/5 minutes'],
      ['timeCycle', 'PT10M'],
    ])('%s %s is not', async (name, value) => {
      const issues = await c7(timer(tag(name, value)));
      expect(summary(issues)).toEqual(['error t c7.timerValueInvalid timerEventDefinitionValue']);
      expect(issues[0].params).toMatchObject({ element: 't', timerType: name, value });
    });

    it('a timer with no time points at the type when none is chosen, at the value when one is empty', async () => {
      expect(summary(await c7(timer('')))).toEqual(['error t c7.timerValueRequired timerEventDefinitionType']);
      expect(summary(await c7(timer(tag('timeDuration', ''))))).toEqual(['error t c7.timerValueRequired timerEventDefinitionValue']);
    });

    it('checks a boundary timer and a timer start event of an event subprocess', async () => {
      const issues = await c7(
        '<bpmn:task id="a" /><bpmn:boundaryEvent id="b" attachedToRef="a"><bpmn:timerEventDefinition id="x">' +
          tag('timeDuration', 'soon') +
          '</bpmn:timerEventDefinition></bpmn:boundaryEvent><bpmn:subProcess id="sp" triggeredByEvent="true"><bpmn:startEvent id="st"><bpmn:timerEventDefinition id="y">' +
          tag('timeCycle', 'nope') +
          '</bpmn:timerEventDefinition></bpmn:startEvent></bpmn:subProcess>',
      );
      expect(summary(issues)).toEqual(['error b c7.timerValueInvalid timerEventDefinitionValue', 'error st c7.timerValueInvalid timerEventDefinitionValue']);
    });
  });

  describe('retry cycles', () => {
    const retry = (value: string, attrs = 'camunda:asyncAfter="true"') =>
      `<bpmn:serviceTask id="a" camunda:expression="\${x}" ${attrs}><bpmn:extensionElements><camunda:failedJobRetryTimeCycle>${value}</camunda:failedJobRetryTimeCycle></bpmn:extensionElements></bpmn:serviceTask>`;

    it.each(['R3/PT10M', 'R/PT1H', 'PT5M,PT10M,PT20M', 'PT30S', '${retries}'])('%s is valid', async (value) => {
      expect(await c7(retry(value))).toEqual([]);
    });

    it.each(['3 times', 'R3', 'R3/soon', 'R3/PT5M/PT5M', 'PT5M;PT10M', ''])('"%s" is not, and is a warning', async (value) => {
      expect(summary(await c7(retry(value)))).toEqual(['warn a c7.retryCycleInvalid retryTimeCycle']);
    });

    it('has no field to jump to when the step is not async', async () => {
      expect(summary(await c7(retry('nope', '')))).toEqual(['warn a c7.retryCycleInvalid ']);
    });
  });

  it('a multi-instance needs a collection or a cardinality', async () => {
    const mi = (id: string, attrs: string, inner = '') => `<bpmn:userTask id="${id}"><bpmn:multiInstanceLoopCharacteristics id="${id}_mi" ${attrs}>${inner}</bpmn:multiInstanceLoopCharacteristics></bpmn:userTask>`;
    const issues = await c7(
      mi('a', '') +
        mi('ok1', 'camunda:collection="${items}" camunda:elementVariable="item"') +
        mi('ok2', '', '<bpmn:loopCardinality xsi:type="bpmn:tFormalExpression" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">3</bpmn:loopCardinality>') +
        '<bpmn:userTask id="plain"><bpmn:standardLoopCharacteristics id="l" /></bpmn:userTask>',
    );
    expect(summary(issues)).toEqual(['error a c7.multiInstanceCollectionRequired collection']);
  });

  it('skips a process that is not executable', async () => {
    const xml = doc('c7', proc('<bpmn:serviceTask id="a" /><bpmn:callActivity id="b" />', 'isExecutable="false"'));
    expect(await lintXml(xml, 'c7')).toEqual([]);
  });

  it('checks nested sub processes and every executable process', async () => {
    const xml = doc(
      'c7',
      '<bpmn:process id="P1" isExecutable="true" camunda:historyTimeToLive="P1D"><bpmn:subProcess id="sp"><bpmn:serviceTask id="deep" /></bpmn:subProcess></bpmn:process>' +
        '<bpmn:process id="P2" isExecutable="true" camunda:historyTimeToLive="P1D"><bpmn:callActivity id="call" /></bpmn:process>',
    );
    expect(summary(await lintXml(xml, 'c7'))).toEqual([
      'error deep c7.implementationRequired implementationType',
      'error call c7.calledElementRequired calledElementType',
    ]);
  });

  it('adds the plugin rule: a history time to live is only an info', async () => {
    expect(summary(await lintXml(doc('c7', proc('<bpmn:task id="t" />')), 'c7'))).toEqual(['info P camunda.propertyRequired historyTimeToLive']);
  });

  it('does not run on Camunda 8', async () => {
    expect((await c8('<bpmn:callActivity id="b" />')).some((i) => i.rule.startsWith('c7/'))).toBe(false);
  });
});
