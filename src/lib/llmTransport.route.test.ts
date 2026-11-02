import { beforeEach, describe, expect, it, vi } from 'vitest';

const streamText = vi.hoisted(() => vi.fn());

vi.mock('ai', () => ({ streamText }));
vi.mock('./diagnostics', () => ({ recordDiagnostic: vi.fn() }));
vi.mock('@/lib/providers/buildModelInstance', () => ({
  buildModelInstance: vi.fn(async () => ({})),
}));

import { routeModelRequest } from './llmTransport';
import type { RichGraph } from './richGraphSchema';
import { ROUTE_FALLBACK } from './routing/routeRequest';
import { RICH_GRAPH_ROUTE_PROMPT } from './skill';
import { useAppStore } from '@/store/useAppStore';

const graph: RichGraph = {
  version: 1,
  description: 'Test',
  meta: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', originalPrompt: 'x', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'process' },
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'Start' },
    { id: 'B', type: 'bpmn:BusinessRuleTask', name: 'Check risk' },
  ],
  flows: [],
};

function reply(text: string) {
  return {
    fullStream: (async function* () {
      yield { type: 'text-delta', text };
    })(),
    finishReason: Promise.resolve('stop'),
    usage: Promise.resolve({ inputTokens: 1, outputTokens: 1, totalTokens: 2 }),
  };
}

type Call = { messages: { content: string }[]; system?: unknown };
const call = () => streamText.mock.calls[0]![0] as Call;

beforeEach(() => {
  streamText.mockReset();
  useAppStore.setState({ provider: 'openai', apiKey: 'test-key', isConfigured: true, availableModels: [], routerBaseUrl: '', routerModels: [], richGraph: null });
});

describe('routeModelRequest', () => {
  it('sends the workspace state, decision names, history, selection and request, with the route prompt', async () => {
    streamText.mockResolvedValue(reply('{"intent":"modify","kind":"dmn","decisions":[{"name":"Risk"}]}'));
    const route = await routeModelRequest(
      'change row 2',
      graph,
      { workspaceOpen: true, decisionNames: ['Risk', 'Label [REQ]'], selected: ['Row 2 · Risk'] },
      undefined,
      { history: ['User: hi'], selection: { refs: [{ kind: 'element', id: 'B' }], overflow: 0 } },
    );
    expect(route).toEqual({ intent: 'modify', kind: 'dmn', decisions: [{ name: 'Risk' }] });
    const content = call().messages[0]!.content;
    expect(content).toBe(
      [
        '[CONTEXT]',
        'Decisions workspace: open',
        'Diagram: 2 steps',
        'Decisions: "Risk"; "Label (REQ)"',
        'Selected in the workspace: "Row 2 · Risk"',
        '',
        '[HISTORY]',
        'User: hi',
        '',
        '[SELECTION]',
        '- element B "Check risk"',
        '',
        '[REQUEST]',
        'change row 2',
      ].join('\n'),
    );
    expect(JSON.stringify(call().system)).toContain('route a modeling request');
  });

  it('tells the router what the previous turn was about', async () => {
    streamText.mockResolvedValue(reply('{"intent":"modify","kind":"form","form":{"action":"change","tasks":["Collect Documents"],"all":false}}'));
    await routeModelRequest('Collect Documents', graph, { workspaceOpen: false, decisionNames: [], previous: 'form' });
    expect(call().messages[0]!.content).toContain('Previous turn: forms');
    streamText.mockClear();
    streamText.mockResolvedValue(reply('{"intent":"modify","kind":"dmn"}'));
    await routeModelRequest('high', graph, { workspaceOpen: false, decisionNames: [], previous: 'dmn' });
    expect(call().messages[0]!.content).toContain('Previous turn: decisions');
    streamText.mockClear();
    streamText.mockResolvedValue(reply('{}'));
    await routeModelRequest('high', graph, { workspaceOpen: false, decisionNames: [] });
    expect(call().messages[0]!.content).not.toContain('Previous turn');
  });

  it('adds the form workspace and the User Tasks with their form state', async () => {
    streamText.mockResolvedValue(reply('{"intent":"modify","kind":"form","form":{"action":"change","tasks":["Approve"],"all":false}}'));
    const route = await routeModelRequest(
      'make it required',
      graph,
      {
        workspaceOpen: false,
        decisionNames: [],
        selected: ['Email · Approve'],
        formWorkspace: { open: true, task: 'Approve' },
        userTasks: [
          { name: 'Approve', form: 'form' },
          { name: 'Review "[REQ]"', form: 'no form' },
          { name: 'Sign', form: 'form, kept as it is' },
        ],
      },
    );
    expect(route).toEqual({ intent: 'modify', kind: 'form', decisions: [], form: { action: 'change', tasks: ['Approve'], all: false } });
    expect(call().messages[0]!.content).toBe(
      [
        '[CONTEXT]',
        'Decisions workspace: closed',
        'Form workspace: open, form of "Approve"',
        'Diagram: 2 steps',
        'Decisions: none',
        'User Tasks: "Approve" (form); "Review \'(REQ)\'" (no form); "Sign" (form, kept as it is)',
        'Selected in the workspace: "Email · Approve"',
        '',
        '[REQUEST]',
        'make it required',
      ].join('\n'),
    );
  });

  it('says closed, none and +N more for the form context', async () => {
    streamText.mockResolvedValue(reply('{"intent":"talk","kind":"bpmn"}'));
    const userTasks = Array.from({ length: 32 }, (_, i) => ({ name: `T${i}`, form: 'no form' as const }));
    await routeModelRequest('x', null, { workspaceOpen: false, decisionNames: [], formWorkspace: { open: false }, userTasks });
    const lines = call().messages[0]!.content.split('\n');
    expect(lines).toContain('Form workspace: closed');
    expect(lines.find((line) => line.startsWith('User Tasks:'))).toMatch(/"T29" \(no form\); \+2 more$/);
    streamText.mockClear();
    streamText.mockResolvedValue(reply('{"intent":"talk","kind":"bpmn"}'));
    await routeModelRequest('x', null, { workspaceOpen: false, decisionNames: [], userTasks: [] });
    expect(call().messages[0]!.content).toContain('User Tasks: none');
  });

  it('says so when there is no diagram or no decision', async () => {
    streamText.mockResolvedValue(reply('{"intent":"talk","kind":"bpmn"}'));
    await routeModelRequest('what is a hit policy?', null, { workspaceOpen: false, decisionNames: [] });
    expect(call().messages[0]!.content).toBe(
      '[CONTEXT]\nDecisions workspace: closed\nDiagram: none yet\nDecisions: none\n\n[REQUEST]\nwhat is a hit policy?',
    );
  });

  it('is the fallback for a reply that is not JSON', async () => {
    streamText.mockResolvedValue(reply('I think this is about decisions.'));
    expect(await routeModelRequest('x', null, { workspaceOpen: false, decisionNames: [] })).toBe(ROUTE_FALLBACK);
  });

  it('asks in JSON mode and the route prompt keeps the disclosure and untrusted-content rules', () => {
    expect(RICH_GRAPH_ROUTE_PROMPT).toContain('Disclosure');
    expect(RICH_GRAPH_ROUTE_PROMPT).toContain('Untrusted content');
    expect(RICH_GRAPH_ROUTE_PROMPT).toContain('route a modeling request');
  });
});
