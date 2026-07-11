import { streamText } from 'ai';
import type { ModelMessage, FinishReason } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { useAppStore } from '@/store/useAppStore';
import { getAdapter } from './providers';
import type { ProviderId, UIMessage } from './providers';
import { MAX_TOKENS } from './llmLimits';
import { GraphResponse } from './graphSchema';
import type { GraphResponse as GraphResponseType } from './graphSchema';
import { RichGraph } from './richGraphSchema';
import type { RichGraph as RichGraphType } from './richGraphSchema';
import { RICH_GRAPH_ANALYZE_PROMPT, RICH_GRAPH_EDIT_PROMPT } from './skill';

export interface StreamEvent {
  type: 'text_start' | 'text_delta' | 'text_end' | 'finish';
  text?: string;
  finishReason?: FinishReason;
}

function buildModelInstance(provider: ProviderId, apiKey: string, modelToUse: string, routerBaseUrl?: string) {
  if (provider === 'openai') {
    return createOpenAI({ apiKey })(modelToUse);
  } else if (provider === 'anthropic') {
    return createAnthropic({ apiKey, headers: { 'anthropic-dangerous-direct-browser-access': 'true' } })(modelToUse);
  } else if (provider === 'gemini') {
    return createGoogleGenerativeAI({ apiKey })(modelToUse);
  } else if (provider === 'router') {
    if (!routerBaseUrl) throw new Error('Base URL is required for Custom Router. Please configure it in Settings.');
    if (!modelToUse) throw new Error('No model selected. Please add and select a model in Settings.');
    return createOpenAI({ apiKey, baseURL: routerBaseUrl })(modelToUse);
  }
  throw new Error(`Unsupported provider: ${provider}`);
}

export async function* streamLLMResponse(
  messages: UIMessage[],
  systemPrompt: string,
  customModel?: string
): AsyncGenerator<StreamEvent, void, unknown> {
  const state = useAppStore.getState();
  const { provider, apiKey } = state;

  if (!apiKey) {
    throw new Error('API Key is required. Please configure it in Settings.');
  }

  try {
    const adapter = getAdapter(provider as ProviderId);
    const modelToUse = customModel || adapter.defaultModel;
    const formattedMessages: ModelMessage[] = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

    const modelInstance = buildModelInstance(provider as ProviderId, apiKey, modelToUse, state.routerBaseUrl);

    const result = await streamText({
      model: modelInstance,
      system: systemPrompt,
      messages: formattedMessages,
      // @ts-expect-error - Mismatch between core ai and provider types
      maxTokens: MAX_TOKENS,
    });

    for await (const textPart of result.textStream) {
      yield { type: 'text_delta', text: textPart };
    }

    const finishReason = await result.finishReason;
    yield { type: 'finish', finishReason };
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
}

const RETRY_HINT = 'Your last response failed JSON parsing. Output ONLY a raw JSON object — no markdown fences, no extra text.';

import { extractJson } from './richGraphParse';
export { extractJson } from './richGraphParse';

// Coerce model's shorthand connection formats into SideConnection objects
function coerceConn(v: unknown): { toId: string; kind: 'sequence' | 'message'; label?: string } {
  if (typeof v === 'string') return { toId: v, kind: 'sequence' };
  const o = v as Record<string, unknown>;
  return { toId: String(o.toId ?? o.id ?? ''), kind: (o.kind as 'sequence' | 'message') ?? 'sequence', ...(o.label ? { label: String(o.label) } : {}) };
}

const OP_MAP: Record<string, string> = {
  addNode: 'add_node',
  removeNode: 'remove_node',
  rename: 'rename',
  moveNode: 'move',
  setLane: 'set_lane',
  connect: 'connect',
  disconnect: 'disconnect',
  addLane: 'add_lane',
  removeLane: 'remove_lane',
};

function normalizeNode(n: Record<string, unknown>): Record<string, unknown> {
  const node: Record<string, unknown> = { ...n };
  if (node.label !== undefined && node.name === undefined) node.name = node.label;
  if (node.connections && typeof node.connections === 'object') {
    const coerced: Record<string, unknown> = {};
    for (const [side, val] of Object.entries(node.connections as Record<string, unknown>)) {
      coerced[side] = coerceConn(val);
    }
    node.connections = coerced;
  } else {
    node.connections = {};
  }
  if (Array.isArray(node.extraEdges)) {
    node.extraEdges = node.extraEdges.map((e: unknown) => coerceConn(e));
  }
  return node;
}

function normalizeOp(raw: Record<string, unknown>): Record<string, unknown>[] {
  const rawOp = String(raw.op ?? raw.type ?? '');
  const op = OP_MAP[rawOp] ?? rawOp;

  // updateNode with connections → expand to individual connect ops
  if ((rawOp === 'updateNode' || rawOp === 'update_node') && raw.connections) {
    const conns = raw.connections as Record<string, unknown>;
    return Object.entries(conns).map(([side, val]) => {
      const conn = coerceConn(val);
      return { op: 'connect', fromId: raw.id, fromSide: side, toId: conn.toId, kind: conn.kind, ...(conn.label ? { label: conn.label } : {}) };
    });
  }

  const normalized: Record<string, unknown> = { ...raw, op };
  delete normalized.type;

  if (op === 'add_node' && normalized.node && typeof normalized.node === 'object') {
    normalized.node = normalizeNode(normalized.node as Record<string, unknown>);
  }

  return [normalized];
}

// Normalize raw parsed JSON to match GraphResponse schema
function preprocessGraph(raw: unknown): unknown {
  if (typeof raw !== 'object' || !raw) return raw;
  const obj = { ...(raw as Record<string, unknown>) };

  // Normalize lanes: "label" → "name"
  if (Array.isArray(obj.lanes)) {
    obj.lanes = obj.lanes.map((l: Record<string, unknown>) => ({
      ...l,
      name: String(l.name ?? l.label ?? ''),
    }));
  }

  // Normalize nodes: "label" → "name", coerce connection values
  if (Array.isArray(obj.nodes)) {
    obj.nodes = obj.nodes.map((n: Record<string, unknown>) => normalizeNode(n));
  }

  // Normalize patch ops: type→op, camelCase→snake_case, expand updateNode
  if (Array.isArray(obj.ops)) {
    obj.ops = (obj.ops as Record<string, unknown>[]).flatMap(normalizeOp);
  }

  return obj;
}

function parseGraphResponse(text: string): GraphResponseType {
  const json = extractJson(text);
  const raw = JSON.parse(json);
  return GraphResponse.parse(preprocessGraph(raw));
}

async function collectStream(
  messages: UIMessage[],
  systemPrompt: string,
  customModel?: string,
): Promise<string> {
  let text = '';
  for await (const event of streamLLMResponse(messages, systemPrompt, customModel)) {
    if (event.type === 'text_delta' && event.text) text += event.text;
  }
  return text;
}

export async function generateGraph(
  messages: UIMessage[],
  systemPrompt: string,
  customModel?: string,
): Promise<GraphResponseType> {
  const text = await collectStream(messages, systemPrompt, customModel);
  try {
    return parseGraphResponse(text);
  } catch {
    // Single retry: show model what it produced + ask for raw JSON
    const retryMessages: UIMessage[] = [
      ...messages,
      { role: 'assistant', content: text },
      { role: 'user', content: RETRY_HINT },
    ];
    const retryText = await collectStream(retryMessages, systemPrompt, customModel);
    return parseGraphResponse(retryText);
  }
}

// -----------------------------------------------------------------------------
// Semantic pipeline (Phase 3+): RichGraph transport
// -----------------------------------------------------------------------------

const RICH_RETRY_HINT =
  'Your last response failed schema validation. Output ONLY the raw JSON object matching the RichGraph schema — no fences, no prose.';

export function parseRichGraph(text: string): RichGraphType {
  const json = extractJson(text);
  const raw = JSON.parse(json);
  return RichGraph.parse(raw);
}

export async function analyzeRichGraph(
  prompt: string,
  customModel?: string,
): Promise<RichGraphType> {
  const messages: UIMessage[] = [{ role: 'user', content: prompt }];
  const text = await collectStream(messages, RICH_GRAPH_ANALYZE_PROMPT, customModel);
  try {
    return parseRichGraph(text);
  } catch {
    const retryMessages: UIMessage[] = [
      ...messages,
      { role: 'assistant', content: text },
      { role: 'user', content: RICH_RETRY_HINT },
    ];
    const retryText = await collectStream(retryMessages, RICH_GRAPH_ANALYZE_PROMPT, customModel);
    return parseRichGraph(retryText);
  }
}

export async function editRichGraph(
  current: RichGraphType,
  prompt: string,
  customModel?: string,
): Promise<RichGraphType> {
  const content = `[STATE]\n${JSON.stringify(current)}\n\n[REQ]\n${prompt}`;
  const messages: UIMessage[] = [{ role: 'user', content }];
  const text = await collectStream(messages, RICH_GRAPH_EDIT_PROMPT, customModel);
  try {
    return parseRichGraph(text);
  } catch {
    const retryMessages: UIMessage[] = [
      ...messages,
      { role: 'assistant', content: text },
      { role: 'user', content: RICH_RETRY_HINT },
    ];
    const retryText = await collectStream(retryMessages, RICH_GRAPH_EDIT_PROMPT, customModel);
    return parseRichGraph(retryText);
  }
}
