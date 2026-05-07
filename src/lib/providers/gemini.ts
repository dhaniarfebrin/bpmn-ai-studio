import type { ProviderAdapter, UIMessage } from './types';

export const geminiAdapter: ProviderAdapter = {
  defaultModel: 'gemini-1.5-flash',

  endpoint(model: string) {
    // Note: apiKey will be added as query param in the transport
    return `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent`;
  },

  buildHeaders(_apiKey: string) {
    return {
      'Content-Type': 'application/json',
    };
  },

  buildRequestBody(messages: UIMessage[], _model: string, systemPrompt: string) {
    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'user' ? 'user' : 'model',
        parts: [{ text: m.content }],
      }));

    return {
      contents,
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 100000,
        thinkingConfig: {
          thinkingBudget: 2048,
        },
      },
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
              if (buffer.trim()) {
                try {
                  const parsed = JSON.parse(buffer);
                  const text = parsed.candidates?.[0]?.content?.parts?.[0]?.text;
                  if (text) {
                    if (!messageStarted) {
                      controller.enqueue(
                        new TextEncoder().encode(JSON.stringify({ type: 'text_start' }) + '\n')
                      );
                      messageStarted = true;
                    }
                    controller.enqueue(
                      new TextEncoder().encode(JSON.stringify({ type: 'text_delta', text }) + '\n')
                    );
                  }
                } catch {
                  // Invalid JSON, skip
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

            // Process complete JSON objects, tracking whether we're inside strings
            let i = 0;
            let objectStart = 0;
            let braceDepth = 0;
            let inString = false;
            let escaped = false;

            while (i < buffer.length) {
              const char = buffer[i];

              if (escaped) {
                escaped = false;
              } else if (char === '\\' && inString) {
                escaped = true;
              } else if (char === '"') {
                inString = !inString;
              } else if (!inString) {
                if (char === '{') {
                  if (braceDepth === 0) {
                    objectStart = i;
                  }
                  braceDepth++;
                } else if (char === '}') {
                  braceDepth--;

                  if (braceDepth === 0) {
                    const jsonStr = buffer.substring(objectStart, i + 1);

                    try {
                      const parsed = JSON.parse(jsonStr);
                      const text = parsed.candidates?.[0]?.content?.parts?.[0]?.text;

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
                    } catch {
                      // Invalid JSON, skip
                    }
                  }
                }
              }

              i++;
            }

            // Keep unparsed content in buffer
            if (braceDepth === 0 && !inString) {
              buffer = '';
            } else {
              buffer = buffer.substring(objectStart);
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
