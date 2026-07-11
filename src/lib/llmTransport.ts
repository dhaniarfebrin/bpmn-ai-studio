import { streamText, generateText } from 'ai';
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

// Strip ```json ... ``` fences and find outermost JSON object
function extractJson(text: string): string {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) return fence[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) return text.slice(start, end + 1);
  return text.trim();
}

// Coerce model's shorthand connection formats into SideConnection objects
function coerceConn(v: unknown): { toId: string; kind: 'sequence' | 'message'; label?: string } {
  if (typeof v === 'string') return { toId: v, kind: 'sequence' };
  const o = v as Record<string, unknown>;
  return { toId: String(o.toId ?? o.id ?? ''), kind: (o.kind as 'sequence' | 'message') ?? 'sequence', ...(o.label ? { label: String(o.label) } : {}) };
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
    obj.nodes = obj.nodes.map((n: Record<string, unknown>) => {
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
    });
  }

  return obj;
}

function parseGraphResponse(text: string): GraphResponseType {
  const json = extractJson(text);
  const raw = JSON.parse(json);
  return GraphResponse.parse(preprocessGraph(raw));
}

export async function generateGraph(
  messages: UIMessage[],
  systemPrompt: string,
  customModel?: string,
): Promise<GraphResponseType> {
  const state = useAppStore.getState();
  const { provider, apiKey } = state;

  if (!apiKey) throw new Error('API Key is required. Please configure it in Settings.');

  const adapter = getAdapter(provider as ProviderId);
  const modelToUse = customModel || adapter.defaultModel;
  const formattedMessages: ModelMessage[] = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

  const modelInstance = buildModelInstance(provider as ProviderId, apiKey, modelToUse, state.routerBaseUrl);

  try {
    const result = await generateText({
      model: modelInstance,
      system: systemPrompt,
      messages: formattedMessages,
      // @ts-expect-error - Mismatch between core ai and provider types
      maxTokens: MAX_TOKENS,
    });
    return parseGraphResponse(result.text);
  } catch {
    // Single retry
    const retryMessages: ModelMessage[] = [
      ...formattedMessages,
      { role: 'assistant', content: RETRY_HINT },
    ];
    const retry = await generateText({
      model: modelInstance,
      system: systemPrompt,
      messages: retryMessages,
      // @ts-expect-error - Mismatch between core ai and provider types
      maxTokens: MAX_TOKENS,
    });
    return parseGraphResponse(retry.text);
  }
}
