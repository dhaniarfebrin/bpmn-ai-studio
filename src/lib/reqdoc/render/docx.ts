/**
 * DOCX renderer for the requirements document. Import it dynamically (`await import(...)`) from
 * the UI: the `docx` library is a separate chunk and must stay out of the first load.
 * Pure: a DocModel (plus optional tables and a PNG of the diagram) goes in, a Blob comes out.
 */
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  ImageRun,
  PageNumber,
  PageOrientation,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type { DocItem, DocLang, DocModel, DocSection } from '../model';
import type { ScreenTable } from '../derive/forms';
import type { RuleTable } from '../derive/rules';
import { fill, textTable, type TextKey } from '../templates/text';

export interface DocxOptions {
  /** The diagram as PNG bytes; drawn in the `diagram` section. Other bytes are ignored. */
  diagramPng?: Uint8Array;
  /** Screen tables from `deriveForms`; each sits under the item with the same requirement id. */
  screens?: ScreenTable[];
  /** Decision tables from `deriveRules`; each sits under the item that introduces the decision. */
  rules?: RuleTable[];
}

const TABLE_TEXT = {
  en: {
    field: 'Field',
    type: 'Type',
    required: 'Required',
    validation: 'Validation',
    showWhen: 'Shown when',
    notes: 'Notes',
    rule: 'Rule',
    note: 'Note',
  },
  id: {
    field: 'Isian',
    type: 'Tipe',
    required: 'Wajib',
    validation: 'Validasi',
    showWhen: 'Ditampilkan jika',
    notes: 'Catatan',
    rule: 'Aturan',
    note: 'Catatan',
  },
} satisfies Record<DocLang, Record<string, string>>;

// A4 in twips; the library swaps width and height for landscape.
const PAGE = { width: 11906, height: 16838 };
const MARGIN = 1440;
// Usable picture box in pixels (96 dpi) for portrait and landscape A4 with 2.54 cm margins.
const BOX = { portrait: { w: 600, h: 840 }, landscape: { w: 930, h: 500 } };
const CONFIRM_COLOR = '7C2D12';
const HEADER_FILL = 'E5E7EB';

/** Control characters that are not valid in XML would corrupt the file. */
const clean = (s: string) =>
  Array.from(s)
    .filter((ch) => {
      const c = ch.charCodeAt(0);
      return !(c < 9 || c === 11 || c === 12 || (c > 13 && c < 32) || c === 0xfffe || c === 0xffff);
    })
    .join('');

function confirmRun(label: string, size?: number): TextRun {
  return new TextRun({
    text: ` [${label}]`,
    bold: true,
    color: CONFIRM_COLOR,
    highlight: 'yellow',
    ...(size ? { size } : {}),
  });
}

function itemParagraph(item: DocItem, t: Record<TextKey, string>): Paragraph {
  const runs: TextRun[] = [];
  if (item.reqId) runs.push(new TextRun({ text: `${clean(item.reqId)}  `, bold: true }));
  runs.push(new TextRun(clean(item.text)));
  if (item.status === 'confirm') runs.push(confirmRun(t['status.confirm']));
  return new Paragraph({
    children: runs,
    spacing: { after: 100 },
    ...(item.reqId ? {} : { bullet: { level: 0 } }),
  });
}

/** An edited section is plain text: blank lines split paragraphs, `- ` starts a bullet. */
function overrideParagraphs(text: string): Paragraph[] {
  return clean(text)
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
    .map((line) => {
      const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
      return new Paragraph({
        children: [new TextRun(bullet ? bullet[1] : line.trim())],
        spacing: { after: 100 },
        ...(bullet ? { bullet: { level: 0 } } : {}),
      });
    });
}

const THIN = { style: BorderStyle.SINGLE, size: 4, color: '9CA3AF' };
const BORDERS = {
  top: THIN,
  bottom: THIN,
  left: THIN,
  right: THIN,
  insideHorizontal: THIN,
  insideVertical: THIN,
};

function cell(text: string, opts: { head?: boolean; confirm?: string } = {}): TableCell {
  const runs = [new TextRun({ text: clean(text), bold: opts.head, size: 18 })];
  if (opts.confirm) runs.push(confirmRun(opts.confirm, 18));
  return new TableCell({
    children: [new Paragraph({ children: runs })],
    margins: { top: 40, bottom: 40, left: 80, right: 80 },
    ...(opts.head
      ? { shading: { type: ShadingType.CLEAR, fill: HEADER_FILL, color: 'auto' } }
      : {}),
  });
}

function table(
  head: string[],
  rows: { cells: string[]; confirm?: string }[],
  widths?: number[]
): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: BORDERS,
    ...(widths ? { columnWidths: widths } : {}),
    rows: [
      ...(head.length
        ? [
            new TableRow({
              tableHeader: true,
              cantSplit: true,
              children: head.map((h) => cell(h, { head: true })),
            }),
          ]
        : []),
      ...rows.map(
        (r) =>
          new TableRow({
            cantSplit: true,
            children: r.cells.map((c, i) => cell(c, i === 0 ? { confirm: r.confirm } : {})),
          })
      ),
    ],
  });
}

function spacer(): Paragraph {
  return new Paragraph({ spacing: { after: 120 } });
}

function screenTable(st: ScreenTable, lang: DocLang, confirmLabel: string): Table {
  const c = TABLE_TEXT[lang];
  return table(
    [c.field, c.type, c.required, c.validation, c.showWhen, c.notes],
    st.rows.map((r) => ({
      cells: [r.label, r.type, r.required, r.validation, r.showWhen, r.note],
      confirm: r.status === 'confirm' ? confirmLabel : undefined,
    }))
  );
}

function ruleTable(
  rt: RuleTable,
  lang: DocLang,
  confirmByReqId: Map<string, boolean>,
  confirmLabel: string
): Table {
  const c = TABLE_TEXT[lang];
  const withNote = rt.rows.some((r) => r.note);
  const head = [c.rule, ...rt.inputs, ...rt.outputs, ...(withNote ? [c.note] : [])];
  const pad = (a: string[], n: number) => Array.from({ length: n }, (_, i) => a[i] ?? '');
  return table(
    head,
    rt.rows.map((r) => ({
      cells: [
        r.reqId,
        ...pad(r.when, rt.inputs.length),
        ...pad(r.then, rt.outputs.length),
        ...(withNote ? [r.note ?? ''] : []),
      ],
      confirm: confirmByReqId.get(r.reqId) ? confirmLabel : undefined,
    }))
  );
}

type Block = Paragraph | Table;

/** Items of one section with tables placed under their anchor item and duplicate lines dropped. */
function sectionBlocks(
  section: DocSection,
  lang: DocLang,
  t: Record<TextKey, string>,
  tables: { screens: ScreenTable[]; rules: RuleTable[] }
): Block[] {
  if (section.override) return overrideParagraphs(section.override.text);

  const screenByReq = new Map(
    tables.screens.filter((s) => s.rows.length > 0).map((s) => [s.reqId, s])
  );
  const screenTasks = new Map(
    tables.screens.filter((s) => s.rows.length > 0).map((s) => [s.taskId, s])
  );
  const ruleByReq = new Map(
    tables.rules.flatMap((r) => r.rows.map((row) => [row.reqId, r] as const))
  );
  const ruleByDecision = new Map(tables.rules.map((r) => [r.decisionId, r]));

  // A field line repeats a screen table row, a rule line repeats a decision table row.
  const duplicate = (i: DocItem) => {
    const screen = screenTasks.get(i.refs[0]);
    if (screen && i.refs.length === 2 && !i.reqId && screen.rows.some((r) => r.key === i.refs[1]))
      return true;
    return !!i.reqId && ruleByReq.has(i.reqId);
  };
  const confirmByReqId = new Map(
    section.items.filter((i) => i.reqId).map((i) => [i.reqId!, i.status === 'confirm'])
  );

  const kept = section.items.filter((i) => !duplicate(i));
  // Anchor of a screen table: the last kept line of that screen. Of a decision table: its header line.
  const after = new Map<DocItem, Block[]>();
  const place = (anchor: DocItem | undefined, block: Block) => {
    if (!anchor) return false;
    after.set(anchor, [...(after.get(anchor) ?? []), block]);
    return true;
  };
  const used = new Set<ScreenTable | RuleTable>();
  for (const st of screenByReq.values()) {
    const head = kept.find((i) => i.reqId === st.reqId);
    if (!head) continue;
    const lines = kept.filter((i) => i.refs[0] === st.taskId && (i === head || !i.reqId));
    if (place(lines[lines.length - 1], screenTable(st, lang, t['status.confirm']))) used.add(st);
  }
  for (const rt of ruleByDecision.values()) {
    if (rt.rows.length === 0) continue;
    const head = kept.find((i) => !i.reqId && i.refs[0] === rt.decisionId);
    if (place(head, ruleTable(rt, lang, confirmByReqId, t['status.confirm']))) used.add(rt);
  }

  const blocks: Block[] = [];
  for (const item of kept) {
    blocks.push(itemParagraph(item, t));
    for (const b of after.get(item) ?? []) blocks.push(b, spacer());
  }
  return blocks;
}

/** Width and height of a PNG from its IHDR chunk; undefined for anything that is not a PNG. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 24 || sig.some((b, i) => bytes[i] !== b)) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  return width > 0 && height > 0 ? { width, height } : undefined;
}

function diagramImage(
  png: Uint8Array,
  landscape: boolean,
  size: { width: number; height: number }
): Paragraph {
  const box = landscape ? BOX.landscape : BOX.portrait;
  const k = Math.min(1, box.w / size.width, box.h / size.height);
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    children: [
      new ImageRun({
        type: 'png',
        data: png,
        transformation: { width: Math.round(size.width * k), height: Math.round(size.height * k) },
        altText: { title: 'Diagram', description: 'Process diagram', name: 'diagram' },
      }),
    ],
  });
}

function titlePage(
  model: DocModel,
  t: Record<TextKey, string>,
  info: DocSection | undefined
): Block[] {
  const { meta } = model;
  const fields: [TextKey, string][] = [
    ['meta.title', meta.title],
    ['meta.version', meta.version],
    ['meta.date', meta.date],
    ['meta.author', meta.author],
    ['meta.client', meta.client],
    ['meta.status', meta.status || t['meta.statusDraft']],
  ];
  const blocks: Block[] = [
    new Paragraph({ spacing: { before: 2400, after: 400 }, children: [] }),
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { after: 400 },
      children: [new TextRun(clean(fill(t[`doc.title.${model.template}`], { name: meta.title })))],
    }),
    table(
      [],
      fields.map(([k, v]) => ({ cells: [t[k], v || t['status.notSet']] }))
    ),
    spacer(),
  ];
  if (meta.sourceUpdatedAt)
    blocks.push(
      new Paragraph({
        spacing: { after: 200 },
        children: [
          new TextRun({
            text: clean(fill(t['meta.generatedFrom'], { date: meta.sourceUpdatedAt })),
            italics: true,
          }),
        ],
      })
    );
  if (info?.enabled) {
    if (info.override) blocks.push(...overrideParagraphs(info.override.text));
    else blocks.push(...info.items.map((i) => itemParagraph(i, t)));
  }
  blocks.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 400, after: 160 },
      children: [new TextRun(t['meta.approvals'])],
    }),
    table(
      [
        t['meta.approvalName'],
        t['meta.approvalRole'],
        t['meta.approvalDate'],
        t['meta.approvalSignature'],
      ],
      [0, 1, 2].map(() => ({ cells: ['', '', '', ''] }))
    )
  );
  return blocks;
}

function footer(model: DocModel, t: Record<TextKey, string>): Footer {
  const left = model.meta.sourceUpdatedAt
    ? clean(fill(t['meta.generatedFrom'], { date: model.meta.sourceUpdatedAt }))
    : clean(model.meta.title);
  return new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new TextRun({ text: `${left}  |  `, size: 16, color: '6B7280' }),
          new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '6B7280' }),
        ],
      }),
    ],
  });
}

/**
 * Builds the .docx. Sections are numbered here in order (the model keeps them flat); the `info`
 * section feeds the title page and is not numbered. The diagram gets its own page, landscape
 * when the picture is wider than tall.
 */
export async function renderDocx(model: DocModel, options: DocxOptions = {}): Promise<Blob> {
  const t = textTable(model.lang);
  const tables = { screens: options.screens ?? [], rules: options.rules ?? [] };
  const png = options.diagramPng ? pngSize(options.diagramPng) : undefined;
  const landscape = !!png && png.width > png.height;

  const info = model.sections.find((s) => s.id === 'info');
  const body = model.sections.filter((s) => s.enabled && s.id !== 'info');

  const common = {
    page: {
      size: { width: PAGE.width, height: PAGE.height },
      margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
    },
  };
  const footers = { default: footer(model, t) };
  const groups: { children: Block[]; landscape: boolean }[] = [{ children: [], landscape: false }];
  const push = (blocks: Block[], forceNew?: { landscape: boolean }) => {
    if (forceNew) groups.push({ children: [], landscape: forceNew.landscape });
    groups[groups.length - 1].children.push(...blocks);
  };

  let n = 0;
  for (const section of body) {
    n += 1;
    const heading = new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 320, after: 140 },
      keepNext: true,
      children: [new TextRun(clean(`${n}. ${t[section.titleKey as TextKey] ?? section.titleKey}`))],
    });
    let blocks = sectionBlocks(section, model.lang, t, tables);
    const isDiagram = section.id === 'diagram';
    if (isDiagram && png && options.diagramPng)
      blocks = [...blocks, diagramImage(options.diagramPng, landscape, png)];
    if (blocks.length === 0)
      blocks = [
        new Paragraph({ children: [new TextRun({ text: t['status.none'], italics: true })] }),
      ];
    if (isDiagram && png) {
      push([heading, ...blocks], { landscape });
      groups.push({ children: [], landscape: false });
    } else push([heading, ...blocks]);
  }

  const children = (g: { children: Block[] }) =>
    g.children.length ? g.children : [new Paragraph({ children: [] })];
  const nonEmpty = groups.filter((g, i) => g.children.length > 0 || i === 0);
  const doc = new Document({
    creator: clean(model.meta.author) || 'BPMN AI Studio',
    title: clean(model.meta.title),
    styles: {
      default: { document: { run: { font: 'Calibri', size: 22 } } },
      paragraphStyles: [
        {
          id: 'Title',
          name: 'Title',
          basedOn: 'Normal',
          next: 'Normal',
          run: { size: 48, bold: true },
        },
        {
          id: 'Heading1',
          name: 'heading 1',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          run: { size: 30, bold: true },
        },
        {
          id: 'Heading2',
          name: 'heading 2',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          run: { size: 26, bold: true },
        },
      ],
    },
    sections: [
      { properties: common, footers, children: titlePage(model, t, info) },
      ...nonEmpty.map((g) => ({
        properties: {
          page: {
            ...common.page,
            size: {
              ...common.page.size,
              orientation: g.landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
            },
          },
        },
        footers,
        children: children(g),
      })),
    ],
  });
  return Packer.toBlob(doc);
}
