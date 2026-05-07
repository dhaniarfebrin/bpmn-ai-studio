import type { ProviderAdapter, UIMessage } from './types';

export const openaiAdapter: ProviderAdapter = {
  defaultModel: 'gpt-4o-mini',

  endpoint(_model: string) {
    return 'https://api.openai.com/v1/chat/completions';
  },

  buildHeaders(apiKey: string) {
    return {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    };
  },

  buildRequestBody(messages: UIMessage[], model: string, systemPrompt: string) {
    const allMessages = [
      { role: 'system' as const, content: systemPrompt },
      ...messages.filter(m => m.role !== 'system').map(m => ({ role: m.role, content: m.content })),
    ];

    return {
      model,
      messages: allMessages,
      stream: true,
      temperature: 0.7,
    };
  },

  parseStream(response: Response): ReadableStream<Uint8Array> {
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Response has no body');

    return new ReadableStream<Uint8Array>({
      async start(controller) {
        const decoder = new TextDecoder();
        let buffer = '';
        let messageStarted = false;

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) {
              // Process remaining buffer before finishing
              if (buffer.trim() && buffer.startsWith('data: ')) {
                const data = buffer.slice(6).trim();
                if (data !== '[DONE]') {
                  try {
                    const parsed = JSON.parse(data);
                    const content = parsed.choices?.[0]?.delta?.content;
                    if (content) {
                      if (!messageStarted) {
                        controller.enqueue(
                          new TextEncoder().encode(JSON.stringify({ type: 'text_start' }) + '\n')
                        );
                        messageStarted = true;
                      }
                      controller.enqueue(
                        new TextEncoder().encode(
                          JSON.stringify({ type: 'text_delta', text: content }) + '\n'
                        )
                      );
                    }
                  } catch {
                    // Invalid JSON, skip
                  }
                }
              }

              if (messageStarted) {
                controller.enqueue(
                  new TextEncoder().encode(JSON.stringify({ type: 'text_end' }) + '\n')
                );
                controller.enqueue(
                  new TextEncoder().encode(JSON.stringify({ type: 'finish' }) + '\n')
                );
              }
              break;
            }

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              if (!line.trim() || line.startsWith(':')) continue;

              if (line.startsWith('data: ')) {
                const data = line.slice(6).trim();
                if (data === '[DONE]') continue;

                try {
                  const parsed = JSON.parse(data);
                  const content = parsed.choices?.[0]?.delta?.content;

                  if (content) {
                    if (!messageStarted) {
                      controller.enqueue(
                        new TextEncoder().encode(JSON.stringify({ type: 'text_start' }) + '\n')
                      );
                      messageStarted = true;
                    }
                    controller.enqueue(
                      new TextEncoder().encode(
                        JSON.stringify({ type: 'text_delta', text: content }) + '\n'
                      )
                    );
                  }
                } catch {
                  // Invalid JSON, skip
                }
              }
            }
          }
        } catch (error) {
          controller.error(error);
        } finally {
          reader.releaseLock();
          controller.close();
        }
      },
    });
  },
};
