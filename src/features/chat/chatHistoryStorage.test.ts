import { beforeEach, describe, expect, it } from 'vitest';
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
      ]),
    );
    const messages = loadChatMessages();
    expect(messages.map((m) => m.display)).toEqual(['Which?', 'old']);
    expect(messages[0]).not.toHaveProperty('clarify');
    expect(messages[1]).not.toHaveProperty('clarify');
  });
});
