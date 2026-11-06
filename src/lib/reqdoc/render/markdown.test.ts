import { describe, expect, it } from 'vitest';
import type { DocItem, DocModel, DocSection, DocStep } from '../model';
import { escapeMarkdown, renderMarkdown } from './markdown';

const item = (text: string, extra: Partial<DocItem> = {}): DocItem => ({
  text,
  refs: [],
  status: 'ok',
  origin: 'derived',
  ...extra,
});

const step = (over: Partial<DocStep> = {}): DocStep => ({
  elementId: 't_form',
  number: 2,
  title: 'Fill in form',
  type: 'user task',
  lane: 'Employee',
  depth: 0,
  reqIds: ['FR-01', 'UI-01'],
  items: [
    {
      text: 'The system shall let Employee fill in the form.',
      reqId: 'FR-01',
      refs: ['t_form'],
      status: 'ok',
      origin: 'derived',
    },
    {
      text: 'Screen "Leave form".',
      reqId: 'UI-01',
      refs: ['t_form'],
      status: 'ok',
      origin: 'derived',
    },
  ],
  tables: [
    { after: 2, head: ['Field', 'Type'], rows: [{ cells: ['Days', 'Number'], status: 'confirm' }] },
  ],
  next: ['Next: 3. Review'],
  scenarios: ['AC-01'],
  questions: ['Q-01'],
  ...over,
});

const section = (
  id: DocSection['id'],
  items: DocItem[],
  extra: Partial<DocSection> = {}
): DocSection => ({
  id,
  titleKey: `section.${id}`,
  kind: 'derived',
  enabled: true,
  items,
  hash: 'h',
  ...extra,
});

const META: DocModel['meta'] = {
  title: 'T',
  version: '0.1',
  date: '2026-11-02',
  author: '',
  client: '',
  status: 'Draft',
};

const doc = (sections: DocSection[], extra: Partial<DocModel> = {}): DocModel => ({
  template: 'prd',
  lang: 'en',
  meta: META,
  sections,
  ...extra,
});

describe('escapeMarkdown', () => {
  it('escapes markup characters', () => {
    expect(escapeMarkdown('a | b `c` <d> *e* _f_ [g] \\h')).toBe(
      'a \\| b \\`c\\` \\<d\\> \\*e\\* \\_f\\_ \\[g\\] \\\\h'
    );
  });

  it('escapes a line start that makes a block, on every line', () => {
    expect(escapeMarkdown('# Title\n- item\n1. one\n> quote\n+ plus')).toBe(
      '\\# Title\n\\- item\n\\1. one\n\\> quote\n\\+ plus'
    );
  });

  it('leaves plain text, version numbers and negative numbers alone', () => {
    expect(escapeMarkdown('0.1')).toBe('0.1');
    expect(escapeMarkdown('-5 days')).toBe('-5 days');
    expect(escapeMarkdown('Leave request: product')).toBe('Leave request: product');
  });
});

describe('renderMarkdown', () => {
  it('numbers the enabled sections and leaves out the disabled ones', () => {
    const md = renderMarkdown(
      doc([
        section('users', [item('Employee')]),
        section('goals', [item('x')], { enabled: false }),
        section('stories', [item('As Employee, I can file.', { reqId: 'US-01' })]),
      ])
    );
    expect(md).toContain('## 1. Users and roles');
    expect(md).toContain('## 2. User stories');
    expect(md).not.toContain('Problem and goals');
  });

  it('writes the id in bold and marks a to-confirm item', () => {
    const md = renderMarkdown(
      doc([
        section('stories', [
          item('Ask.', { reqId: 'US-01' }),
          item('Open.', { reqId: 'Q-01', status: 'confirm' }),
        ]),
      ])
    );
    expect(md).toContain('- **US-01** Ask.');
    expect(md).toContain('- **Q-01** [?] Open.');
  });

  it('numbers the process flow as an ordered list', () => {
    const md = renderMarkdown(doc([section('flow', [item('A'), item('B')])]));
    expect(md).toContain('1. A\n2. B');
  });

  it('keeps the lines of one item together', () => {
    const md = renderMarkdown(
      doc([section('acceptance', [item('Given a\nWhen b\nThen c', { reqId: 'AC-01' })])])
    );
    expect(md).toContain('- **AC-01** Given a  \n  When b  \n  Then c');
  });

  it('indents the field lines under a screen', () => {
    const md = renderMarkdown(
      doc([
        section('interfaces', [
          item('Screen one', { reqId: 'UI-01' }),
          item('Name: text'),
          item('A step', { reqId: 'INT-01' }),
          item('Loose'),
        ]),
      ])
    );
    expect(md).toContain('- **UI-01** Screen one\n  - Name: text\n- **INT-01** A step\n- Loose');
  });

  it('draws a journey card with its facts, lines, table and ways on; a deeper card gets a deeper heading', () => {
    const md = renderMarkdown(
      doc([
        section('journey', [], {
          steps: [
            step(),
            step({ elementId: 'inner', number: 3, title: 'Inner', depth: 1, tables: [] }),
          ],
        }),
      ])
    );
    expect(md).toContain('### 2. Fill in form\n\n- **Type:** user task\n- **Lane:** Employee');
    expect(md).toContain('- **Requirements:** FR-01, UI-01');
    expect(md).toContain('| Field | Type |');
    expect(md).toContain('| Days [?] | Number |');
    expect(md).toContain('- Next: 3. Review');
    expect(md).toContain('- **Acceptance criteria:** AC-01');
    expect(md).toContain('#### 3. Inner');
  });

  it('escapes a step title', () => {
    const md = renderMarkdown(
      doc([section('journey', [], { steps: [step({ title: '# <b>x</b>' })] })])
    );
    expect(md).not.toContain('<b>');
  });

  it('cannot be broken out of by a name', () => {
    const hostile = '| a |\n# Heading <script>alert(1)</script> `code` [x](http://evil)';
    const md = renderMarkdown(
      doc([section('users', [item(hostile)])], { meta: { ...META, title: '# Boss | <b>' } })
    );
    expect(md).not.toContain('<script>');
    expect(md).not.toContain('<b>');
    expect(md).not.toMatch(/^#+ Heading/m);
    expect(md).toContain('\\<script\\>');
    expect(md).toContain('\\[x\\](http://evil)');
    expect(md.split('\n')[0]).toBe('# \\# Boss \\| \\<b\\>');
  });

  it('prints the document fields and "not set" for an empty one, with a blank approvals table', () => {
    const md = renderMarkdown(doc([section('info', [])]));
    expect(md).toContain('- **Title:** T');
    expect(md).toContain('- **Author:** not set');
    expect(md).toContain('- **Version:** 0.1');
    expect(md).toContain('| Name | Role | Date | Signature |');
    expect(md).toContain('[?] marks an item that is to confirm');
  });

  it('writes the section text of a user override instead of the items', () => {
    const md = renderMarkdown(
      doc([
        section('users', [item('Generated')], {
          override: { text: 'Written by hand.\n\n- one', baseHash: 'h' },
        }),
      ])
    );
    expect(md).toContain('Written by hand.\n\n- one');
    expect(md).not.toContain('Generated');
  });

  it('closes with the source stamp when the diagram time is known', () => {
    const md = renderMarkdown(
      doc([], { meta: { ...META, sourceUpdatedAt: '2026-11-02T09:30:00.000Z' } })
    );
    expect(
      md.trimEnd().endsWith('*Generated from the diagram saved at 2026-11-02T09:30:00.000Z.*')
    ).toBe(true);
  });

  it('ends with one newline and no triple blank lines', () => {
    const md = renderMarkdown(
      doc([section('users', [item('A')]), section('stories', [item('B')])])
    );
    expect(md.endsWith('\n')).toBe(true);
    expect(md.endsWith('\n\n')).toBe(false);
    expect(md).not.toMatch(/\n{3,}/);
  });

  it('uses the Indonesian headings', () => {
    const md = renderMarkdown(doc([section('users', [item('A')])], { lang: 'id' }));
    expect(md).toContain('## 1. Pengguna dan peran');
  });

  it('draws a table between the lines, escapes cells, marks a row to confirm, prints ids as code', () => {
    const md = renderMarkdown(
      doc([
        section('traceability', [item('Before.'), item('After.')], {
          tables: [
            {
              after: 1,
              head: ['Requirement', 'Element', 'Element id'],
              code: [2],
              rows: [
                { cells: ['FR-01', 'A | B <i>', 't_form'], status: 'ok' },
                { cells: ['FR-02', 'Line\none', 'we`ird|id'], status: 'confirm' },
              ],
            },
          ],
        }),
      ])
    );
    expect(md).toContain(
      [
        '- Before.',
        '',
        '| Requirement | Element | Element id |',
        '| --- | --- | --- |',
        '| FR-01 | A \\| B \\<i\\> | `t_form` |',
        '| FR-02 [?] | Line one | ``we`ird\\|id`` |',
        '',
        '- After.',
      ].join('\n')
    );
  });

  it('prints a section that has only tables, and an edited section without them', () => {
    const tables = [
      { after: 0, head: ['Rule'], rows: [{ cells: ['BR-01'], status: 'ok' as const }] },
    ];
    expect(renderMarkdown(doc([section('rules', [], { tables })]))).toContain('| BR-01 |');
    const edited = renderMarkdown(
      doc([section('rules', [], { tables, override: { text: 'Mine.', baseHash: 'h' } })])
    );
    expect(edited).toContain('Mine.');
    expect(edited).not.toContain('BR-01');
  });
});
