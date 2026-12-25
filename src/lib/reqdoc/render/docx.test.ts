// @vitest-environment node
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { DocItem, DocModel, DocSection, DocStep } from '../model';
import { pngSize, renderDocx } from './docx';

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
    {
      after: 2,
      head: ['Field', 'Type'],
      rows: [{ cells: ['Days', 'Number'], status: 'confirm' }],
    },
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

const model = (sections: DocSection[], over: Partial<DocModel> = {}): DocModel => ({
  template: 'srs',
  lang: 'en',
  meta: {
    title: 'Leave request',
    version: '0.1',
    date: '2026-11-02',
    author: 'Dhaniar',
    client: 'Acme',
    status: '',
    sourceUpdatedAt: '2026-11-01T10:00:00Z',
  },
  sections,
  ...over,
});

/** 1x1 white PNG. */
const PNG_1X1 = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  ),
  (c) => c.charCodeAt(0)
);

/** A PNG header that claims a size; enough for the renderer, which never decodes pixels. */
function fakePng(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(PNG_1X1);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

async function unpack(blob: Blob) {
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const xml = strFromU8(files['word/document.xml']);
  const unescape = (s: string) =>
    s
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  const paragraphs = [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((m) =>
    unescape([...m[0].matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((t) => t[1]).join(''))
  );
  return { files, xml, paragraphs, text: paragraphs.join('\n') };
}

describe('renderDocx', () => {
  it('writes a valid zip with the title page, info table and approvals table', async () => {
    const { files, text } = await unpack(await renderDocx(model([section('info', [])])));
    expect(Object.keys(files)).toContain('[Content_Types].xml');
    expect(Object.keys(files)).toContain('word/document.xml');
    // The title is the document title as it is, not the template pattern filled with it again.
    expect(text.match(/Leave request/g)).toHaveLength(2);
    expect(text).not.toContain('software requirements specification');
    for (const w of ['Version', '0.1', 'Author', 'Dhaniar', 'Client', 'Acme', 'Draft'])
      expect(text).toContain(w);
    expect(text).toContain('Generated from the diagram saved at 2026-11-01T10:00:00Z.');
    for (const w of ['Approvals', 'Name', 'Role', 'Signature']) expect(text).toContain(w);
  });

  it('numbers sections in order, skips info and disabled sections', async () => {
    const { paragraphs } = await unpack(
      await renderDocx(
        model([
          section('info', []),
          section('introduction', [item('Hello.')]),
          section('overall', [item('Hidden.')], { enabled: false }),
          section('functional', [item('Do it.', { reqId: 'FR-01' })]),
        ])
      )
    );
    expect(paragraphs).toContain('1. Introduction');
    expect(paragraphs).toContain('2. Functional requirements');
    expect(paragraphs.join('\n')).not.toContain('Hidden.');
    expect(paragraphs.join('\n')).not.toContain('Document information');
    expect(paragraphs).toContain('FR-01  Do it.');
  });

  it('shows a visible "to confirm" marker, highlighted', async () => {
    const { xml, paragraphs } = await unpack(
      await renderDocx(
        model([section('questions', [item('Who approves?', { reqId: 'Q-01', status: 'confirm' })])])
      )
    );
    expect(paragraphs).toContain('Q-01  Who approves? [to confirm]');
    expect(xml).toMatch(/<w:highlight w:val="yellow"\/>/);
  });

  it('uses the Indonesian wording for headings and markers', async () => {
    const { text } = await unpack(
      await renderDocx(
        model([section('questions', [item('Siapa?', { status: 'confirm' })])], { lang: 'id' })
      )
    );
    expect(text).toContain('1. Pertanyaan terbuka');
    expect(text).toContain('[perlu dikonfirmasi]');
    expect(text).toContain('Persetujuan');
  });

  it('prints an override instead of the items', async () => {
    const { text } = await unpack(
      await renderDocx(
        model([
          section('introduction', [item('Generated line.')], {
            override: { text: 'My own text.\n\n- point one\n- point two', baseHash: 'h' },
          }),
        ])
      )
    );
    expect(text).toContain('My own text.');
    expect(text).toContain('point two');
    expect(text).not.toContain('Generated line.');
  });

  it('renders a journey card: heading, facts, lines, table, next, scenarios', async () => {
    const journey = section('journey', [], { steps: [step()] });
    const { xml, text } = await unpack(await renderDocx(model([journey])));
    expect(text).toContain('2. Fill in form');
    for (const w of ['Type: user task', 'Lane: Employee', 'Requirements: FR-01, UI-01'])
      expect(text).toContain(w);
    expect(xml).toContain('<w:tbl>');
    expect(text.indexOf('Screen "Leave form".')).toBeLessThan(text.indexOf('Days'));
    expect(text.indexOf('Days')).toBeLessThan(text.indexOf('Next: 3. Review'));
    expect(text).toContain('Acceptance criteria: AC-01');
    expect(text).toContain('Open questions: Q-01');
  });

  it('prints an edited journey as the user wrote it, without the cards', async () => {
    const journey = section('journey', [], {
      steps: [step()],
      override: { text: 'Mine.', baseHash: 'h' },
    });
    const { text } = await unpack(await renderDocx(model([journey])));
    expect(text).toContain('Mine.');
    expect(text).not.toContain('Fill in form');
  });

  it('renders the tables of a section between its lines, a row to confirm is marked', async () => {
    const functional = section(
      'functional',
      [item('Screen "Leave form".', { reqId: 'UI-01' }), item('Closing line.')],
      {
        tables: [
          {
            after: 1,
            head: ['Field', 'Type', 'Validation'],
            rows: [
              { cells: ['Days', 'Number', 'at least 1'], status: 'ok' },
              { cells: ['Kind', 'Choice', ''], status: 'confirm' },
            ],
          },
        ],
      }
    );
    const { xml, paragraphs, text } = await unpack(await renderDocx(model([functional])));
    expect(xml).toContain('<w:tbl>');
    for (const w of ['Field', 'Validation', 'at least 1', 'Choice']) expect(text).toContain(w);
    expect(paragraphs.filter((p) => p.includes('[to confirm]')).length).toBe(1);
    // Order: the line, then the table, then the closing line.
    expect(text.indexOf('Leave form')).toBeLessThan(text.indexOf('Days'));
    expect(text.indexOf('Kind')).toBeLessThan(text.indexOf('Closing line.'));
  });

  it('prints the tables of a section that has no lines', async () => {
    const { text } = await unpack(
      await renderDocx(
        model([
          section('traceability', [], {
            tables: [
              {
                after: 0,
                head: ['Requirement', 'Element'],
                rows: [{ cells: ['FR-01', 'Fill in leave form'], status: 'ok' }],
              },
            ],
          }),
        ])
      )
    );
    expect(text).toContain('FR-01');
    expect(text).not.toContain('none');
  });

  it('prints an edited section as its text, without the tables', async () => {
    const { text } = await unpack(
      await renderDocx(
        model([
          section('rules', [item('Generated.')], {
            tables: [{ after: 1, head: ['Rule'], rows: [{ cells: ['BR-01'], status: 'ok' }] }],
            override: { text: 'My rules.', baseHash: 'h' },
          }),
        ])
      )
    );
    expect(text).toContain('My rules.');
    expect(text).not.toContain('BR-01');
  });

  it('embeds the diagram PNG in its own section, landscape for a wide picture', async () => {
    const { files, xml } = await unpack(
      await renderDocx(model([section('introduction', [item('Hi.')]), section('diagram', [])]), {
        diagramPng: fakePng(2000, 800),
      })
    );
    expect(Object.keys(files).some((f) => f.startsWith('word/media/'))).toBe(true);
    expect(xml).toContain('<w:drawing>');
    expect(xml).toMatch(/w:orient="landscape"/);
  });

  it('keeps a tall diagram portrait and skips bytes that are not a PNG', async () => {
    const tall = await unpack(
      await renderDocx(model([section('diagram', [])]), { diagramPng: fakePng(400, 900) })
    );
    expect(tall.xml).not.toMatch(/w:orient="landscape"/);
    expect(tall.xml).toContain('<w:drawing>');
    const bad = await unpack(
      await renderDocx(model([section('diagram', [])]), { diagramPng: new Uint8Array([1, 2, 3]) })
    );
    expect(bad.xml).not.toContain('<w:drawing>');
  });

  it('prints "none" for an empty section and strips control characters', async () => {
    const { text, xml } = await unpack(
      await renderDocx(
        model([section('events', []), section('questions', [item('Bad\u0001 text <b>&</b>')])])
      )
    );
    expect(text).toContain('none');
    expect(xml).not.toContain('\u0001');
    expect(text).toContain('Bad text <b>&</b>');
    expect(xml).toContain('&lt;b&gt;&amp;');
  });
});

describe('pngSize', () => {
  it('reads the IHDR size', () => {
    expect(pngSize(PNG_1X1)).toEqual({ width: 1, height: 1 });
    expect(pngSize(fakePng(30, 20))).toEqual({ width: 30, height: 20 });
    expect(pngSize(new Uint8Array(40))).toBeUndefined();
  });

  it('prints the RACI table', async () => {
    const raci: DocSection = {
      ...section('raci', []),
      tables: [
        {
          after: 0,
          head: ['ID', 'Task', 'Responsible', 'Accountable', 'Consulted', 'Informed'],
          code: [0],
          rows: [{ cells: ['RACI-01', 'Do it', 'HR', 'Boss', '', ''], status: 'ok' }],
        },
      ],
    };
    const { text } = await unpack(await renderDocx(model([raci])));
    expect(text).toContain('RACI-01');
    expect(text).toContain('Accountable');
  });
});
