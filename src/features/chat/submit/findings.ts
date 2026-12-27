// An answer to a check of the diagram ends with lines "FINDING: <step id> | <problem> | <fix>". Code takes them out of the
// text and returns them as cards; the id is resolved against the graph here and is never shown.
import type { RichGraph } from '@/lib/richGraphSchema';
import { refLabel } from '@/lib/selectionContext';

export const MAX_FINDINGS = 8;

export type Finding = { elementId?: string; name?: string; problem: string; fix: string };

const LINE = /^[ \t]*(?:[-*][ \t]+)?FINDING:(.*)$/;

export function parseFindings(reply: string, graph: RichGraph | null): { text: string; findings: Finding[] } {
  const ids = new Set(graph?.elements.map((element) => element.id));
  const findings: Finding[] = [];
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const line of reply.split('\n')) {
    const match = LINE.exec(line);
    if (!match) {
      kept.push(line);
      continue;
    }
    const parts = match[1].split('|').map((part) => part.replace(/\s+/g, ' ').trim());
    const [id, problem] = parts;
    const fix = parts.slice(2).join(' | ').trim();
    if (!problem || !fix) {
      // Malformed: the words stay, as a bullet; a step id does not.
      const rest = parts.filter((part) => part !== '' && !ids.has(part)).join(' | ');
      if (rest) kept.push(`- ${rest}`);
      continue;
    }
    const key = JSON.stringify([id, problem, fix]);
    if (seen.has(key) || findings.length >= MAX_FINDINGS) continue;
    seen.add(key);
    findings.push({
      ...(graph && ids.has(id) && { elementId: id, name: refLabel(graph, { kind: 'element', id }) }),
      problem,
      fix,
    });
  }
  return { text: kept.join('\n').trim(), findings };
}

// What the model reads of the reply in later turns: numbered, so "fix number 2" works, with names and no ids.
export function findingsPayload(text: string, findings: Finding[]): string {
  const lines = findings.map(
    (finding, index) => `${index + 1}. ${finding.name ? `${finding.name}: ` : ''}${finding.problem} Fix: ${finding.fix}`,
  );
  return [text, ...lines].filter(Boolean).join('\n');
}
