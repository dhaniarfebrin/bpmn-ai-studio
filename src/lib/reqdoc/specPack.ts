import { strToU8 } from 'fflate';
import type { DocItem, DocModel, DocStep } from './model';
import { escapeMarkdown, stepLines } from './render/markdown';
import { fill, textTable, type TextKey } from './templates/text';

/**
 * The spec pack: the SRS as a set of small files a coding agent reads one at a time. Pure; the zip,
 * the diagram XML and the forms are the caller's (`features/reqdoc/reqdocExport.ts`). Nothing is
 * decided here: an item to confirm keeps its `[?]` mark, and AGENTS.snippet.md says never to build it.
 */

export const SPEC_PACK_SCHEMA_VERSION = 1;

export interface SpecPackInput {
  /** The diagram XML, with forms linked and decisions embedded. */
  bpmn: string;
  /** Form files by pack path (`forms/<id>.form`). */
  forms: Record<string, string>;
}

/** Lower-case ASCII words joined by `-`, at most 40 characters; `fallback` when nothing is left. */
export function packSlug(text: string, fallback: string): string {
  const slug = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return slug || fallback;
}

const list = (values: string[]) => `[${values.map((v) => JSON.stringify(v)).join(', ')}]`;

function frontMatter(step: DocStep): string {
  const lines = ['---', `element: ${JSON.stringify(step.elementId)}`, `type: ${JSON.stringify(step.type)}`];
  if (step.lane) lines.push(`lane: ${JSON.stringify(step.lane)}`);
  lines.push(`requirements: ${list(step.reqIds)}`);
  lines.push(`next: ${list(step.next ?? [])}`);
  lines.push(`scenarios: ${list(step.scenarios)}`, `questions: ${list(step.questions)}`, '---', '');
  return lines.join('\n');
}

function section(doc: DocModel, id: string) {
  return doc.sections.find((s) => s.id === id);
}

/** One Gherkin file: a scenario per acceptance criterion; the lines already start with Given/When/Then/And. */
function feature(doc: DocModel, items: DocItem[], t: Record<TextKey, string>): string {
  const out: string[] = [];
  if (doc.lang !== 'en') out.push(`# language: ${doc.lang}`);
  out.push(fill(t['pack.feature.title'], { title: doc.meta.title }), '');
  for (const item of items) {
    out.push(`  @${item.reqId}`, `  ${fill(t['pack.feature.scenario'], { id: item.reqId ?? '' })}`);
    if (item.status === 'confirm') out.push(`    # ${t['pack.feature.confirm']}`);
    for (const line of item.text.split('\n')) out.push(`    ${line}`);
    out.push('');
  }
  return `${out.join('\n').trimEnd()}\n`;
}

function questions(doc: DocModel, t: Record<TextKey, string>): string {
  const items = section(doc, 'questions')?.items ?? [];
  const out = [`# ${t['section.questions']}`, ''];
  if (items.length === 0) out.push(t['pack.questions.none']);
  for (const item of items) {
    const id = item.reqId ? `**${item.reqId}** ` : '';
    out.push(`- ${id}${escapeMarkdown(item.text)}`);
  }
  return `${out.join('\n')}\n`;
}

function readme(doc: DocModel, t: Record<TextKey, string>, stepFiles: [string, DocStep][]): string {
  const files: [string, TextKey][] = [
    ['steps/', 'pack.file.steps'],
    ['acceptance/', 'pack.file.acceptance'],
    ['process.bpmn', 'pack.file.bpmn'],
    ['forms/', 'pack.file.forms'],
    ['open-questions.md', 'pack.file.questions'],
    ['spec.json', 'pack.file.spec'],
    ['AGENTS.snippet.md', 'pack.file.agents'],
  ];
  return `${[
    `# ${fill(t['pack.readme.title'], { title: escapeMarkdown(doc.meta.title) })}`,
    '',
    t['pack.readme.intro'],
    '',
    t['pack.readme.legend'],
    '',
    `## ${t['pack.readme.files']}`,
    '',
    ...files.map(([name, key]) => `- \`${name}\`: ${t[key]}`),
    '',
    `## ${t['pack.readme.steps']}`,
    '',
    ...stepFiles.map(([path, step]) => `- \`${path}\`: ${escapeMarkdown(step.title)}`),
  ].join('\n')}\n`;
}

function agents(t: Record<TextKey, string>): string {
  return `${[
    `## ${t['pack.agents.title']}`,
    '',
    `- ${t['pack.agents.read']}`,
    `- ${t['pack.agents.confirm']}`,
    `- ${t['pack.agents.ids']}`,
  ].join('\n')}\n`;
}

/**
 * Builds the pack from the SRS document, the diagram XML and the form files. Throws for a document
 * that is not the SRS: only the SRS holds the journey the pack is made of.
 */
export function buildSpecPack(doc: DocModel, input: SpecPackInput): Record<string, Uint8Array> {
  const journey = section(doc, 'journey');
  if (doc.template !== 'srs' || !journey?.steps)
    throw new Error('The spec pack needs the SRS document: the PRD has no process journey.');
  const t = textTable(doc.lang);

  const width = Math.max(2, String(journey.steps.length).length);
  const stepFiles: [string, DocStep][] = journey.steps.map((step, i) => {
    const slug = packSlug(step.elementId ? step.title : t['pack.general'], step.elementId || 'general');
    return [`steps/${String(i + 1).padStart(width, '0')}-${slug}.md`, step];
  });

  const files: Record<string, Uint8Array> = {
    'README.md': strToU8(readme(doc, t, stepFiles)),
    'AGENTS.snippet.md': strToU8(agents(t)),
    'spec.json': strToU8(
      `${JSON.stringify({ schemaVersion: SPEC_PACK_SCHEMA_VERSION, ...doc }, null, 2)}\n`
    ),
    'process.bpmn': strToU8(input.bpmn),
    'open-questions.md': strToU8(questions(doc, t)),
  };
  for (const [path, step] of stepFiles)
    files[path] = strToU8(`${frontMatter(step)}${stepLines(step, t).join('\n').trimEnd()}\n`);
  for (const [path, content] of Object.entries(input.forms)) files[path] = strToU8(content);
  const criteria = (section(doc, 'acceptance')?.items ?? []).filter((i) => i.reqId?.startsWith('AC-'));
  if (criteria.length > 0) files['acceptance/process.feature'] = strToU8(feature(doc, criteria, t));
  return files;
}
