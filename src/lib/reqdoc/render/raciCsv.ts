import type { DocModel, DocTable } from '../model';

/**
 * The RACI section table as CSV (RFC 4180): comma separated, CRLF line ends, a UTF-8 BOM so a
 * spreadsheet reads accents, a cell quoted when it holds a comma, quote or line break. A cell that
 * starts with `= + - @` gets a leading `'` so a spreadsheet never runs it as a formula.
 */

const BOM = '﻿';
const FORMULA = /^[=+\-@]/;

function cell(value: string): string {
  const safe = FORMULA.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const raciTable = (doc: DocModel): DocTable | undefined =>
  doc.sections.find((s) => s.id === 'raci')?.tables?.[0];

export const hasRaciRows = (doc: DocModel): boolean => (raciTable(doc)?.rows.length ?? 0) > 0;

/** The CSV text, or '' when the document has no RACI rows. The section's on/off switch does not matter. */
export function renderRaciCsv(doc: DocModel): string {
  const table = raciTable(doc);
  if (!table || table.rows.length === 0) return '';
  const lines = [table.head, ...table.rows.map((r) => r.cells)].map((cells) => cells.map(cell).join(','));
  return `${BOM}${lines.join('\r\n')}\r\n`;
}
