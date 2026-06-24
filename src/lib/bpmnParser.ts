import type { BpmnCommand } from './bpmnCommands';

export type AssistantOutput =
  | { kind: 'replace_xml'; xml: string; explanation: string }
  | { kind: 'commands'; commands: BpmnCommand[]; explanation: string }
  | { kind: 'incomplete_xml'; reason: string; explanation: string }
  | { kind: 'invalid_commands'; reason: string; explanation: string }
  | { kind: 'text_only'; explanation: string };

const XML_PATTERN = /<\?xml[\s\S]*?<\/(?:bpmn:)?definitions>/i;

function isValidCommand(obj: unknown): obj is BpmnCommand {
  if (typeof obj !== 'object' || obj === null) return false;
  const cmd = obj as Record<string, unknown>;
  const action = cmd.action as string;

  if (![
    'APPEND_AFTER', 'RENAME', 'REMOVE', 'CONNECT', 'DISCONNECT', 'REPLACE_TYPE',
    'CREATE_LANE', 'DELETE_LANE', 'RENAME_LANE', 'MOVE_TO_LANE', 'CREATE_POOL',
    'CREATE_NODE'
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
