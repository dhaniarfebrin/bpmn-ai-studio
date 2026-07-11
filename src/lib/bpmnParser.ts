import type { BpmnCommand } from './bpmnCommands';

export type AssistantOutput =
  | { kind: 'replace_xml'; xml: string; explanation: string }
  | { kind: 'commands'; commands: BpmnCommand[]; explanation: string }
  | { kind: 'incomplete_xml'; reason: string; explanation: string }
  | { kind: 'invalid_commands'; reason: string; explanation: string }
  | { kind: 'text_only'; explanation: string };

const XML_PATTERN = /<\?xml[\s\S]*?<\/(?:bpmn:)?definitions>/i;

// Find start of JSON array in raw content, optionally after a ```json fence.
function findJsonArrayStart(content: string): number {
  const fenceMatch = content.match(/```json\s*\n/);
  if (fenceMatch && fenceMatch.index != null) {
    const afterFence = fenceMatch.index + fenceMatch[0].length;
    const bracket = content.indexOf('[', afterFence);
    if (bracket !== -1) return bracket;
  }
  return content.indexOf('[');
}

// Extract every complete top-level object from a (possibly truncated) JSON array text.
// Returns objects successfully parsed and a truncated flag when the array/object is cut.
export function extractCompleteCommands(content: string): {
  commands: BpmnCommand[];
  truncated: boolean;
  explanation: string;
} {
  const arrayStart = findJsonArrayStart(content);
  if (arrayStart === -1) {
    return { commands: [], truncated: false, explanation: content.trim() };
  }

  const commands: BpmnCommand[] = [];
  let i = arrayStart + 1;
  let truncated = true;
  let lastConsumed = arrayStart + 1;

  const len = content.length;
  while (i < len) {
    const ch = content[i];
    if (ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t' || ch === ',') {
      i++;
      continue;
    }
    if (ch === ']') {
      truncated = false;
      lastConsumed = i + 1;
      break;
    }
    if (ch !== '{') {
      i++;
      continue;
    }

    // Walk balanced object honoring strings + escapes.
    let depth = 0;
    let inString = false;
    let escape = false;
    let end = -1;
    for (let j = i; j < len; j++) {
      const c = content[j];
      if (escape) {
        escape = false;
        continue;
      }
      if (inString) {
        if (c === '\\') {
          escape = true;
        } else if (c === '"') {
          inString = false;
        }
        continue;
      }
      if (c === '"') {
        inString = true;
        continue;
      }
      if (c === '{') {
        depth++;
      } else if (c === '}') {
        depth--;
        if (depth === 0) {
          end = j;
          break;
        }
      }
    }
    if (end === -1) break; // partial object -> stop, keep truncated=true

    const objText = content.slice(i, end + 1);
    try {
      const parsed = JSON.parse(objText);
      if (isValidCommand(parsed)) {
        commands.push(parsed);
      }
    } catch {
      // Skip invalid; continue scanning.
    }
    lastConsumed = end + 1;
    i = end + 1;
  }

  // Strip JSON body from explanation.
  const before = content.slice(0, arrayStart).replace(/```json\s*$/i, '');
  const after = content.slice(lastConsumed).replace(/^\s*```/, '');
  const explanation = stripFencedBlocks(before + '\n' + after).trim();

  return { commands, truncated, explanation };
}

function isValidCommand(obj: unknown): obj is BpmnCommand {
  if (typeof obj !== 'object' || obj === null) return false;
  const cmd = obj as Record<string, unknown>;
  const action = cmd.action as string;

  if (![
    'APPEND_AFTER', 'RENAME', 'REMOVE', 'CONNECT', 'DISCONNECT', 'REPLACE_TYPE',
    'CREATE_LANE', 'DELETE_LANE', 'RENAME_LANE', 'MOVE_TO_LANE', 'CREATE_POOL',
    'CREATE_NODE', 'LAYOUT_PLAN'
  ].includes(action)) {
    return false;
  }

  if (action === 'APPEND_AFTER') {
    return typeof cmd.source === 'string' && typeof cmd.nodeType === 'string';
  }
  if (action === 'RENAME') {
    return typeof cmd.target === 'string' && typeof cmd.name === 'string';
  }
  if (action === 'REMOVE') {
    return typeof cmd.target === 'string';
  }
  if (action === 'CONNECT' || action === 'DISCONNECT') {
    return typeof cmd.from === 'string' && typeof cmd.to === 'string';
  }
  if (action === 'REPLACE_TYPE') {
    return typeof cmd.target === 'string' && typeof cmd.newType === 'string';
  }
  if (action === 'CREATE_LANE') {
    return typeof cmd.name === 'string';
  }
  if (action === 'DELETE_LANE') {
    return typeof cmd.laneId === 'string';
  }
  if (action === 'RENAME_LANE') {
    return typeof cmd.laneId === 'string' && typeof cmd.name === 'string';
  }
  if (action === 'MOVE_TO_LANE') {
    return typeof cmd.nodeId === 'string' && typeof cmd.laneId === 'string';
  }
  if (action === 'CREATE_POOL') {
    return typeof cmd.name === 'string';
  }
  if (action === 'CREATE_NODE') {
    return typeof cmd.id === 'string' && typeof cmd.nodeType === 'string';
  }
  if (action === 'LAYOUT_PLAN') {
    if (!Array.isArray(cmd.lanes)) return false;
    return (cmd.lanes as unknown[]).every(
      (lane) =>
        typeof (lane as Record<string, unknown>).id === 'string' &&
        Array.isArray((lane as Record<string, unknown>).nodes) &&
        ((lane as Record<string, unknown>).nodes as unknown[]).every((n) => typeof n === 'string')
    );
  }

  return false;
}

function stripFencedBlocks(text: string): string {
  return text
    .replace(/```(?:json|xml)?\s*\n[\s\S]*?\n```/g, '')
    .split('\n')
    .filter((line) => line.trim() !== '```')
    .join('\n')
    .trim();
}

export function parseAssistantOutput(content: string): AssistantOutput {
  // Look for fenced JSON commands FIRST. Since we are moving to 100% JSON Commands architecture,
  // we want to prioritize this and ignore any hallucinated XML if JSON commands exist.
  const jsonBlockMatch = content.match(/```json\s*\n([\s\S]*?)\n```/);
  if (jsonBlockMatch) {
    const jsonStr = jsonBlockMatch[1];
    try {
      const parsed = JSON.parse(jsonStr);
      if (Array.isArray(parsed) && parsed.every(isValidCommand)) {
        const explanation = stripFencedBlocks(content.replace(jsonBlockMatch[0], '')).trim();
        return { kind: 'commands', commands: parsed as BpmnCommand[], explanation };
      }
      return {
        kind: 'invalid_commands',
        reason: 'JSON commands array structure or properties are invalid',
        explanation: stripFencedBlocks(content.replace(jsonBlockMatch[0], '')).trim(),
      };
    } catch {
      return {
        kind: 'invalid_commands',
        reason: 'Malformed JSON inside markdown block',
        explanation: stripFencedBlocks(content.replace(jsonBlockMatch[0], '')).trim(),
      };
    }
  }

  // Fallback: If no JSON commands, look for XML (legacy / fallback)
  const hasXmlStart = /<\?xml/i.test(content) || /<definitions/i.test(content);
  const hasXmlEnd = /<\/(?:bpmn:)?definitions>/i.test(content);
  
  if (hasXmlStart && !hasXmlEnd) {
    return {
      kind: 'incomplete_xml',
      reason: 'Diagram terlalu besar (XML terpotong). Gunakan JSON Commands secara bertahap.',
      explanation: stripFencedBlocks(content).trim(),
    };
  }

  const xmlMatch = content.match(XML_PATTERN);
  if (xmlMatch) {
    const xml = xmlMatch[0];
    const explanation = stripFencedBlocks(content.replace(xml, '')).trim();
    return { kind: 'replace_xml', xml, explanation };
  }

  // Text only
  return { kind: 'text_only', explanation: content.trim() };
}
