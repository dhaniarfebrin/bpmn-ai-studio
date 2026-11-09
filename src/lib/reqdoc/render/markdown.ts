import { BUILD_EN, BUILD_ID } from '../build.text';
import type { DocItem, DocModel, DocStep, DocTable } from '../model';
import { fill, textTable, type TextKey } from '../templates/text';

/**
 * Markdown renderer of the document model. Every text a user wrote (names, labels, conditions) is
 * escaped, so a name cannot become a heading, a table cell break or a tag. Disabled sections are
 * left out; the enabled ones are numbered in order. A section the user rewrote prints the user's
 * text as written.
 */

/** Escapes what Markdown would read as markup: `\ ` * _ [ ] < > |`, and a line start that makes a block. */
export function escapeMarkdown(text: string): string {
  return text
    .split('\n')
    .map((line) =>
      line
        .replace(/[\\`*_[\]<>|]/g, '\\$&')
        .replace(
          /^(\s*)(#{1,6}(?=\s|$)|[-+](?=\s|$)|>|\d+[.)](?=\s|$))/,
          (_, space: string, mark: string) => `${space}\\${mark}`
        )
    )
    .join('\n');
}

const PLAIN_LIST = new Set(['flow']);

function itemLines(item: DocItem, marker: string, mark: string): string {
  const prefix = [item.reqId ? `**${item.reqId}**` : '', item.status === 'confirm' ? mark : '']
    .filter(Boolean)
    .join(' ');
  const body = escapeMarkdown(item.text);
  const lines = (prefix ? `${prefix} ${body}` : body).split('\n');
  const indent = ' '.repeat(marker.length + 1);
  return `${marker} ${lines.join(`  \n${indent}`)}`;
}

/** `text` as a code span: the fence is longer than any backtick run inside, a pipe cannot end the cell. */
function codeSpan(text: string): string {
  if (!text) return '';
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')}${pad}${fence}`;
}

const cellText = (text: string) => escapeMarkdown(text).replace(/\s*\n\s*/g, ' ');

/** A pipe table; a row to confirm carries the `[?]` mark in its first cell, ids print as code. */
function tableLines(table: DocTable, mark: string): string[] {
  const code = new Set(table.code ?? []);
  const width = table.head.length;
  const row = (cells: string[]) => `| ${cells.join(' | ')} |`;
  return [
    row(table.head.map(cellText)),
    row(table.head.map(() => '---')),
    ...table.rows.map((r) =>
      row(
        Array.from({ length: width }, (_, col) => {
          const cell = code.has(col) ? codeSpan(r.cells[col] ?? '') : cellText(r.cells[col] ?? '');
          return col === 0 && r.status === 'confirm' ? `${cell} ${mark}`.trim() : cell;
        })
      )
    ),
  ];
}

/**
 * Items as a list, with the section's tables between them: a numbered list for the process flow, a
 * field line under its screen is indented.
 */
function itemList(section: { id?: string; items: DocItem[]; tables?: DocTable[] }): string[] {
  const numbered = PLAIN_LIST.has(section.id ?? '');
  const tables = (after: number) => (section.tables ?? []).filter((t) => t.after === after);
  const out: string[] = [];
  const put = (after: number) => {
    for (const table of tables(after)) out.push('', ...tableLines(table, '[?]'), '');
  };
  let parent: DocItem | undefined;
  put(0);
  section.items.forEach((item, i) => {
    if (item.reqId) parent = item;
    const nested = !item.reqId && parent?.reqId?.startsWith('UI-') === true;
    const marker = numbered ? `${i + 1}.` : '-';
    const line = itemLines(item, marker, '[?]');
    out.push(nested ? line.replace(/^/gm, '  ') : line);
    put(i + 1);
  });
  return out;
}

/** One card of the journey: a heading by depth, a key/value list, its lines and tables, the ways on. */
export function stepLines(step: DocStep, t: Record<TextKey, string>): string[] {
  const hashes = '#'.repeat(Math.min(3 + step.depth, 6));
  const title = step.elementId
    ? `${step.number}. ${escapeMarkdown(step.title)}`
    : escapeMarkdown(step.title);
  const facts: [TextKey, string][] = [
    ['step.type', step.type],
    ['step.lane', step.lane ?? ''],
    ['step.from', step.via ?? ''],
    ['step.requirements', step.reqIds.join(', ')],
  ];
  const out = [`${hashes} ${title}`, ''];
  for (const [key, value] of facts)
    if (value) out.push(`- **${t[key]}:** ${escapeMarkdown(value)}`);
  if (out.length > 2) out.push('');
  const body = itemList(step);
  if (body.length) out.push(...body, '');
  if (step.next?.length) out.push(...step.next.map((n) => `- ${escapeMarkdown(n)}`), '');
  if (step.scenarios.length) out.push(`- **${t['step.scenarios']}:** ${step.scenarios.join(', ')}`);
  if (step.questions.length) out.push(`- **${t['step.questions']}:** ${step.questions.join(', ')}`);
  return out;
}

function infoBlock(
  doc: DocModel,
  t: Record<TextKey, string>,
  words: Record<string, string>
): string[] {
  const { meta } = doc;
  const value = (v: string) => (v.trim() ? escapeMarkdown(v) : t['status.notSet']);
  const rows: [TextKey, string][] = [
    ['meta.title', meta.title],
    ['meta.version', meta.version],
    ['meta.date', meta.date],
    ['meta.author', meta.author],
    ['meta.client', meta.client],
    ['meta.status', meta.status],
  ];
  const approval = [
    t['meta.approvalName'],
    t['meta.approvalRole'],
    t['meta.approvalDate'],
    t['meta.approvalSignature'],
  ];
  return [
    ...rows.map(([key, v]) => `- **${t[key]}:** ${value(v)}`),
    '',
    `*${words['legend.confirm']}*`,
    '',
    `### ${t['meta.approvals']}`,
    '',
    `| ${approval.join(' | ')} |`,
    `| ${approval.map(() => '---').join(' | ')} |`,
    ...[0, 1, 2].map(() => `| ${approval.map(() => ' ').join(' | ')} |`),
  ];
}

export function renderMarkdown(doc: DocModel): string {
  const t = textTable(doc.lang);
  const words: Record<string, string> = doc.lang === 'en' ? BUILD_EN : BUILD_ID;
  const out: string[] = [`# ${escapeMarkdown(doc.meta.title)}`, ''];
  let number = 0;
  for (const section of doc.sections) {
    if (!section.enabled) continue;
    number += 1;
    const title = section.titleKey in t ? t[section.titleKey as TextKey] : section.titleKey;
    out.push(`## ${number}. ${title}`, '');
    if (section.override) out.push(section.override.text.trimEnd());
    else if (section.id === 'info') out.push(...infoBlock(doc, t, words));
    else {
      out.push(...itemList(section));
      for (const step of section.steps ?? []) out.push('', ...stepLines(step, t));
    }
    out.push('');
  }
  if (doc.meta.sourceUpdatedAt)
    out.push(
      '---',
      '',
      `*${fill(t['meta.generatedFrom'], { date: doc.meta.sourceUpdatedAt })}*`,
      ''
    );
  return `${out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd()}\n`;
}
