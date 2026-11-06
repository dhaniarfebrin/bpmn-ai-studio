import { describe, expect, it } from 'vitest';
import { PLACEHOLDER } from '../enginePlaceholders';
import type { RichGraph, RichGraphElement } from '../richGraphSchema';
import { build, tidyRules } from './build';
import { digestHash } from './digest';
import { richLeaveInput, templateInput, FIXED_TIME } from './fixtures';
import type { ReqDocInput } from './digest';
import type { DocItem, DocLang, DocModel, DocTemplate, SectionId } from './model';
import { PRD_SECTIONS, SRS_SECTIONS } from './templates';
import { RULES_TEXT } from './derive/rules.text';
import { emptyRegistry, parseReqId } from './ids';

const DATE = '2026-11-02';
const run = (
  input: ReqDocInput,
  lang: DocLang = 'en',
  template: DocTemplate = 'prd',
  registry = emptyRegistry()
) =>
  build(input.graph, input.forms, input.dmn, input.issues, lang, template, registry, {
    date: DATE,
  });

const section = (doc: DocModel, id: SectionId) => {
  const found = doc.sections.find((s) => s.id === id);
  if (!found) throw new Error(`no section ${id}`);
  return found;
};
const ids = (doc: DocModel, id: SectionId) =>
  section(doc, id)
    .items.map((i) => i.reqId)
    .filter(Boolean);
const texts = (doc: DocModel, id: SectionId) => section(doc, id).items.map((i) => i.text);

describe('build: sections', () => {
  it('follows the template list, with a hash and at least one item per section', () => {
    for (const [template, list] of [
      ['prd', PRD_SECTIONS],
      ['srs', SRS_SECTIONS],
    ] as const) {
      const { doc } = run(richLeaveInput(), 'en', template);
      expect(doc.sections.map((s) => s.id)).toEqual(list.map((s) => s.id));
      for (const s of doc.sections) {
        expect(s.hash, s.id).toMatch(/^[0-9a-f]+$/);
        expect(
          s.items.length + (s.tables?.length ?? 0) + (s.steps?.length ?? 0),
          s.id
        ).toBeGreaterThan(0);
        expect(s.titleKey).toBe(`section.${s.id}`);
      }
    }
  });

  it('carries the template meta: title, draft status, date, diagram time', () => {
    const { doc } = run(richLeaveInput(), 'en', 'srs');
    expect(doc.meta).toMatchObject({
      title: 'Leave request: software requirements specification',
      version: '0.1',
      date: DATE,
      author: '',
      client: '',
      status: 'Draft',
      sourceUpdatedAt: FIXED_TIME,
    });
    expect(run(richLeaveInput(), 'id', 'prd').doc.meta.status).toBe('Draf');
  });

  it('lets the caller set the document fields', () => {
    const input = richLeaveInput();
    const { doc } = build(
      input.graph,
      input.forms,
      input.dmn,
      input.issues,
      'en',
      'prd',
      emptyRegistry(),
      {
        date: DATE,
        meta: { author: 'Dhani', version: '1.2', title: 'Custom' },
      }
    );
    expect(doc.meta).toMatchObject({
      author: 'Dhani',
      version: '1.2',
      title: 'Custom',
      date: DATE,
    });
  });

  it('does not say the rules are in the cards when the journey has no cards', () => {
    const base = templateInput('leave-request', 'en');
    const empty = run({ ...base, graph: { ...base.graph, elements: [], flows: [] } }, 'en', 'srs');
    expect(section(empty.doc, 'journey').steps ?? []).toHaveLength(0);
    const inCards = 'The business rules of each step are in its card in the process journey.';
    expect(texts(empty.doc, 'rules')).not.toContain(inCards);
    const full = run(base, 'en', 'srs');
    expect((section(full.doc, 'journey').steps ?? []).length).toBeGreaterThan(0);
  });

  it('gives an empty section one neutral note instead of nothing', () => {
    const { doc } = run(templateInput('leave-request', 'en'), 'en', 'srs');
    const data = section(doc, 'data');
    expect(data.items).toHaveLength(1);
    expect(data.items[0]).toMatchObject({
      text: 'Nothing is modelled for this section yet.',
      status: 'ok',
    });
  });

  it('puts every AI-writable section as a to-confirm placeholder, never as a guess', () => {
    const { doc } = run(richLeaveInput(), 'en', 'prd');
    for (const id of ['goals', 'metrics', 'assumptions'] as const)
      expect(section(doc, id).items.every((i) => i.status === 'confirm')).toBe(true);
    expect(section(doc, 'scope').items.some((i) => i.status === 'confirm')).toBe(true);
  });

  it('writes the diagram description and goal into the summary, and asks when there is none', () => {
    const rich = run(richLeaveInput(), 'en', 'prd').doc;
    expect(texts(rich, 'summary')[0]).toContain('An employee files a leave request');
    expect(texts(rich, 'summary')[1]).toBe(
      'Goal: Employees ask for leave and get a recorded decision.'
    );
    const bare = richLeaveInput();
    bare.graph = {
      ...bare.graph,
      description: '',
      process: { ...bare.graph.process, goal: undefined },
    };
    const empty = run(bare, 'en', 'prd').doc;
    expect(section(empty, 'summary').items).toEqual([
      expect.objectContaining({
        status: 'confirm',
        text: expect.stringContaining('summary is to confirm'),
      }),
    ]);
  });
});

describe('build: tables', () => {
  const { doc } = run(richLeaveInput(), 'en', 'srs');

  const steps = section(doc, 'journey').steps!;
  const stepOf = (id: string) => steps.find((st) => st.elementId === id)!;

  it('moves the screens into tables and keeps the screen heads as lines', () => {
    const cards = steps.filter((st) => st.tables.some((t) => t.head[0] === 'Field'));
    expect(cards.map((st) => st.elementId)).toEqual(['t_form', 't_review', 't_hr']);
    for (const st of cards) {
      expect(st.items.map((i) => i.text).join('\n')).not.toContain('Employee name: Short text');
      expect(st.items.filter((i) => i.reqId?.startsWith('UI-'))).toHaveLength(1);
      // The table prints right after the lines of its screen.
      const table = st.tables.find((t) => t.head[0] === 'Field')!;
      expect(st.items[table.after - 1].refs[0]).toBe(st.elementId);
    }
  });

  it('moves the decision rows into a table; a rule line is not said twice', () => {
    const all = steps.flatMap((st) => st.tables.filter((t) => t.head[0] === 'Rule'));
    expect(all.flatMap((t) => t.rows.map((r) => r.cells[0]))).toEqual(['BR-04', 'BR-05', 'BR-06']);
    const lines = steps.flatMap((st) => st.items.filter((i) => i.reqId?.startsWith('BR-')));
    expect(lines.map((i) => i.reqId)).toEqual(['BR-01', 'BR-02', 'BR-03']);
    expect(stepOf('t_review').reqIds.length).toBeGreaterThan(0);
  });

  it('draws the traceability matrix as one table with the element id in the last column', () => {
    const trace = section(doc, 'traceability');
    expect(trace.items).toEqual([]);
    const [table] = trace.tables ?? [];
    expect(table.head).toEqual(['Requirement', 'Element', 'Type', 'Lane', 'Element id']);
    expect(table.code).toEqual([4]);
    expect(table.rows[0]).toEqual({
      cells: ['FR-01', 'Fill in leave form', 'user task', 'Employee', 't_form'],
      status: 'ok',
      refs: ['t_form'],
    });
  });

  it('a PRD has no screen tables', () => {
    expect(section(run(richLeaveInput(), 'en', 'prd').doc, 'rules').tables).toHaveLength(1);
  });
});

describe('build: ids and registry', () => {
  it('gives PRD and SRS the same ids for the same sources', () => {
    const prd = run(richLeaveInput(), 'en', 'prd');
    const srs = run(richLeaveInput(), 'en', 'srs');
    expect(ids(prd.doc, 'acceptance')).toEqual(ids(srs.doc, 'acceptance'));
    const stepIds = (doc: DocModel, prefix: string) =>
      section(doc, 'journey')
        .steps!.flatMap((st) => st.items.map((i) => i.reqId))
        .filter((x) => x?.startsWith(prefix));
    expect(stepIds(srs.doc, 'BR-')).toEqual(
      ids(prd.doc, 'rules')
        .filter((x) => x!.startsWith('BR-'))
        .filter((x) => stepIds(srs.doc, 'BR-').includes(x))
    );
    expect(ids(prd.doc, 'questions')).toEqual(ids(srs.doc, 'questions'));
    expect(prd.registry).toEqual(srs.registry);
  });

  it('threads one registry: every printed id parses, each kind counts up in one sequence', () => {
    const { doc, registry } = run(richLeaveInput(), 'en', 'srs');
    const all = doc.sections.flatMap((s) =>
      s.items.map((i) => i.reqId).filter((x): x is string => !!x)
    );
    for (const id of all) expect(parseReqId(id), id).not.toBeNull();
    const q = ids(doc, 'questions');
    expect(new Set(q).size).toBe(q.length);
    expect(registry.next.AC).toBe(4);
    expect(registry.next.NFR).toBe(9);
    expect(registry.next.BR).toBe(6);
    expect(registry.next.DATA).toBe(9);
    expect(registry.next.UI).toBe(3);
    expect(registry.next.Q).toBe(q.length);
  });

  it('lists the questions about the diagram before the stale-form questions', () => {
    const rich = richLeaveInput();
    const form = rich.forms.t_form;
    const input = {
      ...rich,
      forms: { ...rich.forms, t_form: { ...form, meta: { ...form.meta, contextHash: 'old' } } },
    };
    const { doc } = run(input, 'en', 'srs');
    const q = section(doc, 'questions').items;
    const stale = q.findIndex((i) => i.text.includes('may no longer match'));
    expect(stale).toBeGreaterThan(0);
    expect(q.slice(stale).every((i) => i.text.includes('may no longer match'))).toBe(true);
    expect(q.map((i) => i.reqId)).toEqual(q.map((_, i) => `Q-0${i + 1}`));
  });

  it('keeps every number when the diagram changes and the registry is passed back', () => {
    const first = run(richLeaveInput(), 'en', 'srs');
    const frOf = (doc: DocModel) =>
      new Map(
        section(doc, 'journey').steps!.flatMap((st) =>
          st.items.filter((i) => i.reqId?.startsWith('FR-')).map((i) => [i.refs[0], i.reqId])
        )
      );
    const before = frOf(first.doc);

    const changed = richLeaveInput();
    const inserted: RichGraphElement = {
      id: 't_extra',
      type: 'bpmn:UserTask',
      name: 'Attach medical note',
      laneId: 'lane_employee',
    };
    changed.graph = {
      ...changed.graph,
      elements: [...changed.graph.elements, inserted],
      flows: changed.graph.flows.flatMap((f) =>
        f.id === 'f1'
          ? [
              { ...f, to: 't_extra' },
              { id: 'f1b', from: 't_extra', to: 't_form', kind: 'sequence' as const },
            ]
          : [f]
      ),
    };
    const second = run(changed, 'en', 'srs', first.registry);
    const after = frOf(second.doc);
    for (const [ref, id] of before) expect(after.get(ref), String(ref)).toBe(id);
    expect(after.get('t_extra')).toBe(
      `FR-${String((first.registry.next.FR ?? 0) + 1).padStart(2, '0')}`
    );
  });

  it('is repeatable: the same input and registry give the same document', () => {
    const a = run(richLeaveInput(), 'id', 'srs');
    const b = run(richLeaveInput(), 'id', 'srs', a.registry);
    expect(b.doc).toEqual(a.doc);
    expect(b.registry).toEqual(a.registry);
  });
});

describe('build: de-duplication and suppression', () => {
  it('lists each gateway once in the business rules', () => {
    const { doc } = run(richLeaveInput(), 'en', 'srs');
    const rules = section(doc, 'journey').steps!.flatMap((st) => st.items.map((i) => i.text));
    for (const name of ['Approved by manager?', 'More than 5 days?', 'Approved by HR?'])
      expect(
        rules.filter((t) => t.startsWith(`Decision "${name}"`)),
        name
      ).toHaveLength(1);
  });

  it('keeps the rule item in the rules and the aggregate question in the open questions', () => {
    const { doc } = run(templateInput('leave-request', 'en'), 'en', 'prd');
    expect(texts(doc, 'rules').some((t) => t.includes('"More than 5 days?"'))).toBe(true);
    const asked = texts(doc, 'questions').filter((t) =>
      t.includes('No condition is defined for these decisions')
    );
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('"More than 5 days?"');
  });

  it('says the same sentence once within a section', () => {
    const { doc } = run(templateInput('purchase-order', 'en'), 'en', 'prd');
    for (const s of doc.sections) {
      const keys = s.items.map((i) => `${i.reqId ?? ''}|${i.text}`);
      expect(new Set(keys).size, s.id).toBe(keys.length);
    }
  });

  const noneItem = (lang: DocLang): DocItem => ({
    text: RULES_TEXT[lang].none,
    refs: [],
    status: 'ok',
    origin: 'derived',
  });
  const rule: DocItem = {
    reqId: 'BR-01',
    text: 'Decision "X"',
    refs: ['g'],
    status: 'ok',
    origin: 'derived',
  };

  it('drops the single "none modelled" item when the section has other content, and only then', () => {
    const graph = richLeaveInput().graph;
    expect(tidyRules(graph, 'en', [noneItem('en'), rule])).toEqual([rule]);
    expect(tidyRules(graph, 'en', [noneItem('en')])).toEqual([noneItem('en')]);
  });

  /** The rich diagram with a parallel multi-instance loop on "Approve long leave". */
  const withLoop = (target: 'c7' | 'c8', body?: Record<string, unknown>) => {
    const input = richLeaveInput();
    const graph: RichGraph = {
      ...input.graph,
      target,
      elements: input.graph.elements.map((e) =>
        e.id === 't_hr'
          ? ({
              ...e,
              loop: { type: 'parallel' },
              ...(body ? { ext: { nested: { loopCharacteristics: body } } } : {}),
            } as RichGraphElement)
          : e
      ),
    };
    return { ...input, graph };
  };
  const loopRule = (input: ReqDocInput) =>
    section(run(input).doc, 'rules').items.find((i) => i.refs.length === 1 && i.refs[0] === 't_hr');

  it('still asks for a cardinality when the diagram and the engine data give none', () => {
    const item = loopRule(withLoop('c8'));
    expect(item).toMatchObject({ status: 'confirm' });
    expect(item!.text).toContain(RULES_TEXT.en['loop.noCardinality']);
  });

  it('does not ask for a cardinality when C8 holds a collection in the engine data', () => {
    const input = withLoop('c8', {
      extensions: [{ $type: 'zeebe:LoopCharacteristics', inputCollection: '= approversSecret' }],
    });
    const item = loopRule(input);
    expect(item).toBeDefined();
    expect(item!.text).not.toContain(RULES_TEXT.en['loop.noCardinality']);
    expect(item!.status).toBe('ok');
    expect(JSON.stringify(run(input).doc)).not.toContain('approversSecret');
  });

  it('does not ask when C7 holds a collection in the engine data', () => {
    const input = withLoop('c7', { props: { 'camunda:collection': '${approversSecret}' } });
    const item = loopRule(input);
    expect(item!.status).toBe('ok');
    expect(item!.text).not.toContain(RULES_TEXT.en['loop.noCardinality']);
  });

  it('still asks when the collection is only the placeholder the app wrote', () => {
    const input = withLoop('c8', {
      extensions: [
        { $type: 'zeebe:LoopCharacteristics', inputCollection: PLACEHOLDER.c8.inputCollection },
      ],
    });
    const item = loopRule(input);
    expect(item).toMatchObject({ status: 'confirm' });
    expect(item!.text).toContain(RULES_TEXT.en['loop.noCardinality']);
  });
});

describe('build: journey coverage', () => {
  const cardIds = (doc: DocModel) => [
    ...section(doc, 'journey').steps!.flatMap((st) => st.items.map((i) => i.reqId)),
    ...section(doc, 'rules').items.map((i) => i.reqId),
  ];

  it('places every FR, UI, INT, EVT, EXC and gateway BR of the catalogue in a card or in the rules', () => {
    for (const input of [richLeaveInput(), templateInput('leave-request', 'en')]) {
      const srs = cardIds(run(input, 'en', 'srs').doc);
      // The same facts, from the same derivers, as the catalogue the PRD template still prints.
      const registry = run(input, 'en', 'prd').registry;
      for (const kind of ['FR', 'UI', 'INT', 'EVT', 'EXC'] as const) {
        const printed = srs.filter((x) => x?.startsWith(`${kind}-`));
        expect(new Set(printed).size, kind).toBe(printed.length);
        expect(printed.length, kind).toBeLessThanOrEqual(registry.next[kind] ?? 0);
      }
    }
  });

  it('gives a gateway rule line a gateway ref, in a card or in the rules', () => {
    const doc = run(richLeaveInput(), 'en', 'srs').doc;
    const lines = [
      ...section(doc, 'journey').steps!.flatMap((st) => st.items),
      ...section(doc, 'rules').items,
    ].filter((i) => i.reqId?.startsWith('BR-') && i.text.startsWith('Decision "'));
    expect(lines.length).toBeGreaterThan(0);
    for (const i of lines) expect(i.refs.length, i.text).toBeGreaterThan(0);
  });

  it('leaves the PRD sections as they were', () => {
    const doc = run(richLeaveInput(), 'en', 'prd').doc;
    expect(doc.sections.some((s) => s.steps)).toBe(false);
    expect(doc.sections.map((s) => s.id)).toEqual(PRD_SECTIONS.map((s) => s.id));
  });
});

describe('build: engine data stays out', () => {
  it('never prints a value from ext', () => {
    const input = richLeaveInput();
    input.graph = {
      ...input.graph,
      target: 'c7',
      elements: input.graph.elements.map((e) =>
        e.id === 't_deduct'
          ? ({
              ...e,
              ext: {
                attrs: {
                  'camunda:class': 'com.secret.TopSecretDelegate',
                  'camunda:topic': 'secret-topic',
                },
              },
            } as RichGraphElement)
          : e
      ),
    };
    for (const template of ['prd', 'srs'] as const)
      for (const lang of ['en', 'id'] as const) {
        const json = JSON.stringify(run(input, lang, template).doc);
        expect(json).not.toContain('TopSecretDelegate');
        expect(json).not.toContain('secret-topic');
      }
  });

  it('never prints the original prompt (D9)', () => {
    const input = richLeaveInput();
    input.graph = {
      ...input.graph,
      meta: { ...input.graph.meta, originalPrompt: 'My private prompt text' },
    };
    expect(JSON.stringify(run(input).doc)).not.toContain('My private prompt text');
  });
});

describe('build: section hashes', () => {
  const hashes = (doc: DocModel) => Object.fromEntries(doc.sections.map((s) => [s.id, s.hash]));

  it('stays the same for the same input and for a layout or timestamp change', () => {
    const base = hashes(run(richLeaveInput(), 'en', 'srs').doc);
    const moved = richLeaveInput();
    moved.graph.meta.updatedAt = '2031-01-01T00:00:00.000Z';
    moved.graph.elements[1] = {
      ...moved.graph.elements[1],
      layout: { center: { x: 1, y: 1 }, scale: 1 },
    };
    expect(hashes(run(moved, 'en', 'srs').doc)).toEqual(base);
  });

  it('changes only the sections a rename touches, and every AI-writable one', () => {
    const base = run(richLeaveInput(), 'en', 'srs').doc;
    const input = richLeaveInput();
    input.graph = {
      ...input.graph,
      elements: input.graph.elements.map((e) =>
        e.id === 't_hr' ? { ...e, name: 'Approve extended leave' } : e
      ),
    };
    const next = run(input, 'en', 'srs').doc;
    const changed = new Set(
      base.sections.filter((s) => s.hash !== section(next, s.id).hash).map((s) => s.id)
    );
    expect(changed.has('journey')).toBe(true);
    expect(changed.has('nfr')).toBe(true); // mixed: reads the whole digest
    expect(changed.has('overall')).toBe(true);
    expect(changed.has('data')).toBe(true); // "Approve extended leave" is a collecting step in the data dictionary
    expect(changed.has('info')).toBe(false);
    expect(digestHash(input)).not.toBe(digestHash(richLeaveInput()));
  });
});

describe('build: leave request template against the plan sample (section 11)', () => {
  const { doc } = run(templateInput('leave-request', 'en'), 'en', 'prd');

  it('lists the three users, three stories and four paths', () => {
    expect(texts(doc, 'users')).toEqual(['Employee', 'Manager', 'HR']);
    expect(ids(doc, 'stories')).toEqual(['US-01', 'US-02', 'US-03']);
    expect(texts(doc, 'stories')[2]).toBe('As HR, I can approve long leave.');
    expect(ids(doc, 'acceptance')).toEqual(['AC-01', 'AC-02', 'AC-03', 'AC-04']);
  });

  it('has three business rules with Yes and a default No branch', () => {
    expect(ids(doc, 'rules')).toEqual(['BR-01', 'BR-02', 'BR-03']);
    expect(texts(doc, 'rules')[1]).toContain(
      'Yes leads to "Approve long leave"; No (default) leads to "Deduct leave balance in HRIS"'
    );
  });

  it('keeps the HRIS and the notifications as to-confirm interfaces', () => {
    const integrations = section(doc, 'integrations').items;
    expect(integrations).toHaveLength(4);
    expect(integrations.every((i) => i.status === 'confirm')).toBe(true);
  });

  it('asks the open questions the sample lists', () => {
    const q = texts(doc, 'questions').join('\n');
    expect(q).toContain('No form is defined');
    expect(q).toContain('"More than 5 days?"');
    expect(q).toContain('Which system does "Deduct leave balance in HRIS" use');
    expect(q).toContain('Through which channel');
    expect(q).toContain('No deadline or timer is modelled');
    expect(q).toContain('No error path is modelled');
  });
});
