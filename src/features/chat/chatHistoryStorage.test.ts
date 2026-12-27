import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setStoragePort } from '@/lib/storagePort';
import { memoryStoragePort } from '@/lib/testing/memoryStoragePort';
import { scopedKey } from '@/lib/workspace';
import { CHAT_STORAGE_KEY, loadChatMessages, saveChatMessages } from './chatHistoryStorage';

beforeEach(() => localStorage.clear());

describe('chat history storage', () => {
  it('keeps a clarifying question with its options across a reload', () => {
    const clarify = { prompt: 'rename the pool to Partner', options: ['Customer', 'Supplier'] };
    saveChatMessages([
      { role: 'user', display: 'hi', payload: 'hi' },
      { role: 'assistant', display: 'Which pool?', payload: 'Which pool?', clarify },
    ]);
    expect(loadChatMessages()[1].clarify).toEqual(clarify);
  });

  it('keeps a message with a malformed clarify but drops the field', () => {
    localStorage.setItem(
      scopedKey(CHAT_STORAGE_KEY),
      JSON.stringify([
        { role: 'assistant', display: 'Which?', payload: 'Which?', clarify: { prompt: 'x', options: [1] } },
        { role: 'assistant', display: 'old', payload: 'old' },
        { role: 'assistant', display: 'Empty', payload: 'Empty', clarify: { prompt: 'x', options: [] } },
      ]),
    );
    const messages = loadChatMessages();
    expect(messages.map((m) => m.display)).toEqual(['Which?', 'old', 'Empty']);
    for (const message of messages) expect(message).not.toHaveProperty('clarify');
  });

  it('keeps the change list and the cancelled flag across a reload', () => {
    const changes = [{ kind: 'added' as const, text: 'Added step "Check"' }];
    saveChatMessages([
      { role: 'user', display: 'slow', payload: 'slow', cancelled: true },
      { role: 'assistant', display: 'Done', payload: 'Applied. Done', changes },
    ]);
    const [question, reply] = loadChatMessages();
    expect(question.cancelled).toBe(true);
    expect(reply.changes).toEqual(changes);
  });

  it('drops a malformed change list but keeps the message', () => {
    localStorage.setItem(
      scopedKey(CHAT_STORAGE_KEY),
      JSON.stringify([
        { role: 'assistant', display: 'a', payload: 'a', changes: [{ kind: 'bogus', text: 'x' }] },
        { role: 'assistant', display: 'b', payload: 'b', changes: [{ kind: 'added' }] },
        { role: 'assistant', display: 'c', payload: 'c', changes: 'nope' },
        { role: 'assistant', display: 'd', payload: 'd', changes: [] },
        { role: 'assistant', display: 'e', payload: 'e', cancelled: true },
      ]),
    );
    const messages = loadChatMessages();
    expect(messages.map((m) => m.display)).toEqual(['a', 'b', 'c', 'd', 'e']);
    for (const message of messages) {
      expect(message).not.toHaveProperty('changes');
      expect(message).not.toHaveProperty('cancelled');
    }
  });

  it('keeps the selection labels of a user message, and drops a malformed list or one on a reply', () => {
    localStorage.setItem(
      scopedKey(CHAT_STORAGE_KEY),
      JSON.stringify([
        { role: 'user', display: 'a', payload: 'a', selection: ['Review', 'HR'] },
        { role: 'user', display: 'b', payload: 'b', selection: ['Review', 3] },
        { role: 'user', display: 'c', payload: 'c', selection: [] },
        { role: 'user', display: 'd', payload: 'd', selection: 'Review' },
        { role: 'assistant', display: 'e', payload: 'e', selection: ['Review'] },
      ]),
    );
    const [kept, ...rest] = loadChatMessages();
    expect(kept.selection).toEqual(['Review', 'HR']);
    for (const message of rest) expect(message).not.toHaveProperty('selection');
  });

  it('keeps the decision a reply opens, and drops it from a user message or when it is not a text', () => {
    localStorage.setItem(
      scopedKey(CHAT_STORAGE_KEY),
      JSON.stringify([
        { role: 'assistant', display: 'a', payload: 'a', openDecision: 'risk' },
        { role: 'assistant', display: 'b', payload: 'b', openDecision: 3 },
        { role: 'assistant', display: 'c', payload: 'c', openDecision: '' },
        { role: 'user', display: 'd', payload: 'd', openDecision: 'risk' },
      ]),
    );
    const [kept, ...rest] = loadChatMessages();
    expect(kept.openDecision).toBe('risk');
    for (const message of rest) expect(message).not.toHaveProperty('openDecision');
  });

  it('keeps the form a reply opens and the Review flavour, and drops them from a user message or when malformed', () => {
    localStorage.setItem(
      scopedKey(CHAT_STORAGE_KEY),
      JSON.stringify([
        { role: 'assistant', display: 'a', payload: 'a', openForm: 'task_a' },
        { role: 'assistant', display: 'b', payload: 'b', openForm: 'task_b', openFormReview: true },
        { role: 'assistant', display: 'c', payload: 'c', openForm: 3, openFormReview: true },
        { role: 'assistant', display: 'd', payload: 'd', openForm: '' },
        { role: 'assistant', display: 'e', payload: 'e', openForm: 'task_e', openFormReview: 'yes' },
        { role: 'user', display: 'f', payload: 'f', openForm: 'task_f' },
      ]),
    );
    const [a, b, c, d, e, f] = loadChatMessages();
    expect(a.openForm).toBe('task_a');
    expect(a).not.toHaveProperty('openFormReview');
    expect(b).toMatchObject({ openForm: 'task_b', openFormReview: true });
    for (const message of [c, d, f]) {
      expect(message).not.toHaveProperty('openForm');
      expect(message).not.toHaveProperty('openFormReview');
    }
    expect(e.openForm).toBe('task_e');
    expect(e).not.toHaveProperty('openFormReview');
  });

  it('keeps the document template a reply opens, and drops a bad value or one on a user message', () => {
    localStorage.setItem(
      scopedKey(CHAT_STORAGE_KEY),
      JSON.stringify([
        { role: 'assistant', display: 'a', payload: 'a', openReqdoc: 'prd' },
        { role: 'assistant', display: 'b', payload: 'b', openReqdoc: 'srs' },
        { role: 'assistant', display: 'c', payload: 'c', openReqdoc: 'doc' },
        { role: 'user', display: 'd', payload: 'd', openReqdoc: 'prd' },
      ]),
    );
    const [a, b, c, d] = loadChatMessages();
    expect(a.openReqdoc).toBe('prd');
    expect(b.openReqdoc).toBe('srs');
    expect(c).not.toHaveProperty('openReqdoc');
    expect(d).not.toHaveProperty('openReqdoc');
  });

  it('keeps the route of an assistant reply, and drops a bad one or one on a user message', () => {
    localStorage.setItem(
      scopedKey(CHAT_STORAGE_KEY),
      JSON.stringify([
        { role: 'assistant', display: 'a', payload: 'a', route: 'form' },
        { role: 'assistant', display: 'b', payload: 'b', route: 'dmn' },
        { role: 'assistant', display: 'c', payload: 'c', route: 'bpmn' },
        { role: 'user', display: 'd', payload: 'd', route: 'form' },
      ]),
    );
    const [a, b, c, d] = loadChatMessages();
    expect(a.route).toBe('form');
    expect(b.route).toBe('dmn');
    expect(c).not.toHaveProperty('route');
    expect(d).not.toHaveProperty('route');
  });

  it('keeps a valid interview state on an assistant message, and drops a bad one or one on a user message', () => {
    localStorage.setItem(
      scopedKey(CHAT_STORAGE_KEY),
      JSON.stringify([
        { role: 'assistant', display: 'a', payload: 'a', interview: { slot: 'next', n: 4 } },
        { role: 'assistant', display: 'b', payload: 'b', interview: { slot: 'bogus', n: 4 } },
        { role: 'assistant', display: 'c', payload: 'c', interview: { slot: 'next', n: 13 } },
        { role: 'assistant', display: 'd', payload: 'd', interview: { slot: 'next', n: 1.5 } },
        { role: 'user', display: 'e', payload: 'e', interview: { slot: 'next', n: 4 } },
      ]),
    );
    const [a, b, c, d, e] = loadChatMessages();
    expect(a.interview).toEqual({ slot: 'next', n: 4 });
    for (const message of [b, c, d, e]) expect(message).not.toHaveProperty('interview');
  });
});

describe('outline', () => {
  it('keeps a valid outline on an assistant message, and drops a bad one or one on a user message', () => {
    const outline = { request: 'draw RFS', text: '1. Plan' };
    localStorage.setItem(
      scopedKey(CHAT_STORAGE_KEY),
      JSON.stringify([
        { role: 'assistant', display: 'a', payload: 'a', outline },
        { role: 'assistant', display: 'b', payload: 'b', outline: { request: 'draw RFS' } },
        { role: 'assistant', display: 'c', payload: 'c', outline: 'x' },
        { role: 'user', display: 'd', payload: 'd', outline },
      ]),
    );
    const [a, b, c, d] = loadChatMessages();
    expect(a.outline).toEqual(outline);
    for (const message of [b, c, d]) expect(message).not.toHaveProperty('outline');
  });
});

describe('findings', () => {
  it('round-trips at most eight valid findings and drops malformed ones', () => {
    const finding = { elementId: 'task', name: 'Review', problem: 'No reject path', fix: 'Add one' };
    const bad = [null, 'text', { problem: 'No fix' }, { problem: 'p', fix: 'f', name: 3 }];
    saveChatMessages([
      { role: 'assistant', display: 'a', payload: 'a', findings: [...bad, ...Array(9).fill(finding)] as never },
      { role: 'assistant', display: 'b', payload: 'b', findings: bad as never },
      { role: 'user', display: 'c', payload: 'c', findings: [finding] },
    ]);
    const [a, b, c] = loadChatMessages();
    expect(a.findings).toEqual(Array(8).fill(finding));
    expect(b).not.toHaveProperty('findings');
    expect(c).not.toHaveProperty('findings');
  });
});

describe('through the storage port', () => {
  afterEach(() => setStoragePort(null));

  it('saves and loads chat through the installed port, not localStorage', () => {
    const port = memoryStoragePort();
    setStoragePort(port);
    const message = { role: 'user' as const, display: 'hi', payload: 'hi' };
    saveChatMessages([message]);
    expect(port.data.has(CHAT_STORAGE_KEY)).toBe(true);
    expect(localStorage.getItem(CHAT_STORAGE_KEY)).toBeNull();
    expect(loadChatMessages()).toEqual([message]);
  });
});
