import { describe, expect, it } from 'vitest';
import * as skill from './skill';

const prompts = Object.entries(skill).filter(([, v]) => typeof v === 'string') as [string, string][];
const byName = (name: string) => prompts.find(([n]) => n === name)![1];

describe('skill prompts', () => {
  it('never force English output', () => {
    for (const [, text] of prompts) {
      expect(text).not.toContain('Always English');
      expect(text).not.toContain('English summary');
    }
  });

  it("follow the user's language where they write text", () => {
    const needle = "same language as the user's request";
    for (const [, text] of prompts) {
      if (text.includes('"description"')) expect(text).toContain(needle);
    }
    expect(byName('RICH_GRAPH_EXPLAIN_PROMPT')).toContain(needle);
  });

  it('keeps the mock routing substrings', () => {
    const all = prompts.map(([, t]) => t).join('\n');
    for (const s of [
      'classify a user request',
      'answer questions about an existing BPMN process',
      'repair a BPMN RichGraph',
      'BPMN 2.0 process analyst',
      'small JSON edit plan',
      'BPMN 2.0 process editor',
    ]) {
      expect(all).toContain(s);
    }
  });

  it('explains [HISTORY] in the edit, ops and explain prompts', () => {
    for (const n of ['RICH_GRAPH_EDIT_PROMPT', 'RICH_GRAPH_OPS_PROMPT', 'RICH_GRAPH_EXPLAIN_PROMPT']) {
      expect(byName(n)).toContain(
        '[HISTORY] is the recent conversation, oldest first: user requests and short assistant replies. Use it only to resolve references such as "that", "the step you added" or "undo that"; [STATE] is always the current truth.',
      );
      expect(byName(n)).not.toContain('[HISTORY] lists earlier user requests');
    }
  });
});

describe('ops prompt clarify rule', () => {
  it('offers the clarify shape only for real ambiguity, never to confirm a clear request', () => {
    const ops = byName('RICH_GRAPH_OPS_PROMPT');
    expect(ops).toContain('{"clarify": {"question"');
    expect(ops).toContain('Never ask to confirm a clear request');
    expect(ops).toContain('only when a pool, lane or step the request names matches two or more items in this graph');
    expect(ops).toContain('An open-ended request ("add error handling", "add an approval step") is NOT ambiguous');
    expect(ops).not.toContain('could mean two or more different edits');
    expect(ops).not.toContain('If the request is ambiguous or needs a structural change, return the full-graph fallback.');
  });
});
