import { extractJson, parseRichGraph } from './richGraphParse';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`llmTransport selfcheck FAIL: ${msg}`);
}

// --- 1: fenced JSON gets stripped ---
{
  const fenced = '```json\n{"a":1}\n```';
  const out = extractJson(fenced);
  assert(out.trim() === '{"a":1}', `1: got ${JSON.stringify(out)}`);
}

// --- 2: JSON wrapped in prose ---
{
  const wrapped = 'Here is your data:\n{"hello":"world"}\nAll done.';
  const out = extractJson(wrapped);
  assert(out === '{"hello":"world"}', `2: got ${JSON.stringify(out)}`);
}

// --- 3: valid RichGraph parses ---
{
  const now = '2026-07-11T00:00:00Z';
  const graph = {
    version: 1,
    description: 'Hello',
    meta: { createdAt: now, updatedAt: now, originalPrompt: 'x', editHistory: [] },
    process: { id: 'Process_1', name: 'P', kind: 'process' },
    elements: [
      { id: 'S', type: 'bpmn:StartEvent', name: 'S' },
    ],
    flows: [],
  };
  const parsed = parseRichGraph(JSON.stringify(graph));
  assert(parsed.version === 1, `3: version`);
  assert(parsed.elements.length === 1, `3: elements`);
  assert(parsed.description === 'Hello', `3: description`);
}

// --- 4: invalid RichGraph throws ---
{
  let threw = false;
  try {
    parseRichGraph('{"version":1,"description":42}');
  } catch {
    threw = true;
  }
  assert(threw, `4: expected throw on invalid schema`);
}

console.log('llmTransport selfcheck PASS');
