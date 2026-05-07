import type { ProviderAdapter, UIMessage } from './types';

export const anthropicAdapter: ProviderAdapter = {
  defaultModel: 'claude-3-5-sonnet-20241022',

  endpoint(_model: string) {
    return 'https://api.anthropic.com/v1/messages';
  },

  buildHeaders(apiKey: string) {
    return {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    };
  },

  buildRequestBody(messages: UIMessage[], model: string, systemPrompt: string) {
    const nonSystemMessages = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role,
        content: m.content,
      }));

    return {
      model,
      max_tokens: 100000,
      system: systemPrompt,
      messages: nonSystemMessages,
      stream: true,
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
              if (buffer.trim()) {
                let currentEvent = '';
                const bufferLines = buffer.split('\n');

                for (const line of bufferLines) {
                  if (!line.trim()) continue;

                  if (line.startsWith('event: ')) {
                    currentEvent = line.slice(7).trim();
                  } else if (line.startsWith('data: ')) {
                    const data = line.slice(6).trim();

                    try {
                      const parsed = JSON.parse(data);

                      if (
                        currentEvent === 'content_block_delta' &&
                        parsed.delta?.type === 'text_delta'
                      ) {
                        const text = parsed.delta.text;
                        if (text) {
                          if (!messageStarted) {
                            controller.enqueue(
                              new TextEncoder().encode(
                                JSON.stringify({ type: 'text_start' }) + '\n'
                              )
                            );
                            messageStarted = true;
                          }
                          controller.enqueue(
                            new TextEncoder().encode(
                              JSON.stringify({ type: 'text_delta', text }) + '\n'
                            )
                          );
                        }
                      }
                    } catch {
                      // Invalid JSON, skip
                    }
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

            let currentEvent = '';
            for (const line of lines) {
              if (!line.trim()) continue;

              if (line.startsWith('event: ')) {
                currentEvent = line.slice(7).trim();
              } else if (line.startsWith('data: ')) {
                const data = line.slice(6).trim();

                try {
                  const parsed = JSON.parse(data);

                  if (
                    currentEvent === 'content_block_delta' &&
                    parsed.delta?.type === 'text_delta'
                  ) {
                    const text = parsed.delta.text;
                    if (text) {
                      if (!messageStarted) {
                        controller.enqueue(
                          new TextEncoder().encode(JSON.stringify({ type: 'text_start' }) + '\n')
                        );
                        messageStarted = true;
                      }
                      controller.enqueue(
                        new TextEncoder().encode(
                          JSON.stringify({ type: 'text_delta', text }) + '\n'
                        )
                      );
                    }
                  }

                  if (currentEvent === 'message_stop') {
                    if (messageStarted) {
                      controller.enqueue(
                        new TextEncoder().encode(JSON.stringify({ type: 'text_end' }) + '\n')
                      );
                      controller.enqueue(
                        new TextEncoder().encode(JSON.stringify({ type: 'finish' }) + '\n')
                      );
                      messageStarted = false;
                    }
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
