// Runnable self-check for extractCompleteCommands.
// Run: `bun run src/lib/bpmnParser.selfcheck.ts`
import assert from 'node:assert/strict';
import { extractCompleteCommands } from './bpmnParser';

// 1) Complete array -> all objects, truncated=false.
{
  const input = `Explanation.\n\`\`\`json\n[\n  { "action": "CREATE_NODE", "id": "S1", "nodeType": "bpmn:StartEvent" },\n  { "action": "APPEND_AFTER", "source": "S1", "nodeType": "bpmn:UserTask", "name": "T1" }\n]\n\`\`\``;
  const out = extractCompleteCommands(input);
  assert.equal(out.commands.length, 2, 'complete: 2 commands');
  assert.equal(out.truncated, false, 'complete: truncated=false');
  assert.match(out.explanation, /Explanation\./);
}

// 2) Truncated mid-object -> only complete objects, truncated=true.
{
  const input = `\`\`\`json\n[\n  { "action": "CREATE_NODE", "id": "S1", "nodeType": "bpmn:StartEvent" },\n  { "action": "APPEND_AFTER", "source": "S1", "nodeType": "bpmn:UserTask", "na`;
  const out = extractCompleteCommands(input);
  assert.equal(out.commands.length, 1, 'truncated mid-object: 1 complete command');
  assert.equal(out.truncated, true, 'truncated mid-object: truncated=true');
}

// 3) Truncated after complete object but no closing ] -> truncated=true.
{
  const input = `\`\`\`json\n[\n  { "action": "REMOVE", "target": "X" },\n  { "action": "REMOVE", "target": "Y" }`;
  const out = extractCompleteCommands(input);
  assert.equal(out.commands.length, 2, 'truncated no-close: 2 commands');
  assert.equal(out.truncated, true, 'truncated no-close: truncated=true');
}

// 4) Skip invalid command objects but keep valid ones.
{
  const input = `\`\`\`json\n[\n  { "action": "REMOVE", "target": "A" },\n  { "action": "NOT_A_REAL_ACTION" },\n  { "action": "REMOVE", "target": "B" }\n]\n\`\`\``;
  const out = extractCompleteCommands(input);
  assert.equal(out.commands.length, 2, 'invalid skipped: 2 valid commands');
  assert.equal(out.truncated, false, 'invalid skipped: truncated=false');
}

// 5) String containing '{' and '}' does not break brace balance.
{
  const input = `\`\`\`json\n[\n  { "action": "RENAME", "target": "A", "name": "hello {tricky} }" }\n]\n\`\`\``;
  const out = extractCompleteCommands(input);
  assert.equal(out.commands.length, 1, 'string with braces: 1 command');
  assert.equal(out.truncated, false, 'string with braces: truncated=false');
}

// 6) No array at all -> 0 commands, truncated=false.
{
  const input = `Just text without any JSON array.`;
  const out = extractCompleteCommands(input);
  assert.equal(out.commands.length, 0, 'no array: 0 commands');
  assert.equal(out.truncated, false, 'no array: truncated=false');
}

// 7) LAYOUT_PLAN is accepted as valid command.
{
  const input = `\`\`\`json\n[\n  { "action": "LAYOUT_PLAN", "lanes": [{ "id": "L1", "name": "HR", "nodes": ["S1", "T1"] }] }\n]\n\`\`\``;
  const out = extractCompleteCommands(input);
  assert.equal(out.commands.length, 1, 'LAYOUT_PLAN valid: 1 command');
  assert.equal(out.commands[0].action, 'LAYOUT_PLAN', 'LAYOUT_PLAN: action correct');
  assert.equal(out.truncated, false, 'LAYOUT_PLAN: truncated=false');
}

// 8) LAYOUT_PLAN with non-array lanes is rejected.
{
  const input = `\`\`\`json\n[\n  { "action": "LAYOUT_PLAN", "lanes": "bad" }\n]\n\`\`\``;
  const out = extractCompleteCommands(input);
  assert.equal(out.commands.length, 0, 'LAYOUT_PLAN invalid lanes: rejected');
}

// eslint-disable-next-line no-console
console.log('bpmnParser selfcheck: OK');
