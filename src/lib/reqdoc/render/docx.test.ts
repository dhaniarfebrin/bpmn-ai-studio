// @vitest-environment node
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { RuleTable } from '../derive/rules';
import type { ScreenTable } from '../derive/forms';
import type { DocItem, DocModel, DocSection } from '../model';
import { pngSize, renderDocx } from './docx';

const item = (text: string, extra: Partial<DocItem> = {}): DocItem => ({
  text,
  refs: [],
  status: 'ok',
  origin: 'derived',
  ...extra,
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

const screen: ScreenTable = {
  reqId: 'UI-01',
  taskId: 'Task_1',
  title: 'Leave form',
  taskName: 'Fill in request',
  rows: [
    {
      key: 'days',
      label: 'Days',
      type: 'Number',
      required: 'required',
      validation: 'at least 1',
      showWhen: '',
      note: '',
      status: 'ok',
    },
    {
      key: 'kind',
      label: 'Kind',
      type: 'Choice',
      required: 'optional',
      validation: '',
      showWhen: '',
      note: '',
      status: 'confirm',
    },
  ],
};

const rule: RuleTable = {
  decisionId: 'Decision_1',
  name: 'Approver',
  hitPolicy: 'UNIQUE',
  inputs: ['Days'],
  outputs: ['Approver'],
  rows: [
    { reqId: 'BR-02', when: ['> 5'], then: ['Director'] },
    { reqId: 'BR-03', when: ['<= 5'], then: [], note: 'Check' },
  ],
  usedBy: [],
};

describe('renderDocx', () => {
  it('writes a valid zip with the title page, info table and approvals table', async () => {
    const { files, text } = await unpack(await renderDocx(model([section('info', [])])));
    expect(Object.keys(files)).toContain('[Content_Types].xml');
    expect(Object.keys(files)).toContain('word/document.xml');
    expect(text).toContain('Leave request: software requirements specification');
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

  it('renders screen and rule tables under their lines and drops the repeated lines', async () => {
    const functional = section('functional', [
      item('Screen "Leave form" (step Fill in request).', { reqId: 'UI-01', refs: ['Task_1'] }),
      item('Days: Number, required.', { refs: ['Task_1', 'days'] }),
      item('Kind: Choice, optional.', { refs: ['Task_1', 'kind'], status: 'confirm' }),
    ]);
    const rules = section('rules', [
      item('Approver: exactly one rule can match.', { refs: ['Decision_1'] }),
      item('When Days > 5, then Approver is Director.', {
        reqId: 'BR-02',
        refs: ['Decision_1', 'r1'],
      }),
      item('When Days <= 5.', { reqId: 'BR-03', refs: ['Decision_1', 'r2'], status: 'confirm' }),
      item('Closing line.'),
    ]);
    const { xml, paragraphs, text } = await unpack(
      await renderDocx(model([functional, rules]), { screens: [screen], rules: [rule] })
    );
    expect(xml).toContain('<w:tbl>');
    for (const w of ['Field', 'Validation', 'Shown when', 'at least 1', 'Choice'])
      expect(text).toContain(w);
    for (const w of ['Rule', 'BR-02', '> 5', 'Director', '<= 5', 'Check'])
      expect(text).toContain(w);
    // Field and rule lines are not printed twice.
    expect(text).not.toContain('Days: Number, required.');
    expect(text).not.toContain('When Days > 5');
    // The confirm status of a dropped line follows into its table row.
    expect(paragraphs.filter((p) => p.includes('[to confirm]')).length).toBe(2);
    // Order: header line, then the table, then the closing line.
    expect(text.indexOf('exactly one rule')).toBeLessThan(text.indexOf('BR-02'));
    expect(text.indexOf('BR-03')).toBeLessThan(text.indexOf('Closing line.'));
  });

  it('keeps every line when no tables are passed', async () => {
    const { text } = await unpack(
      await renderDocx(
        model([
          section('functional', [item('Days: Number, required.', { refs: ['Task_1', 'days'] })]),
        ])
      )
    );
    expect(text).toContain('Days: Number, required.');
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
});
