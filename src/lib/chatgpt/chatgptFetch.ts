// Request fields a ChatGPT-plan request must not carry.
const UNSUPPORTED = [
  'background',
  'conversation',
  'max_output_tokens',
  'max_tool_calls',
  'metadata',
  'moderation',
  'multi_agent',
  'previous_response_id',
  'prompt',
  'prompt_cache_retention',
  'safety_identifier',
  'temperature',
  'top_logprobs',
  'top_p',
  'truncation',
  'user',
];

function toPlanBody(raw: string): string {
  const body = JSON.parse(raw) as Record<string, unknown>;
  for (const key of UNSUPPORTED) delete body[key];
  body.store = false;
  body.stream = true;
  if (Array.isArray(body.input)) {
    body.input = body.input.map((item: { role?: unknown }) =>
      item.role === 'system' ? { ...item, role: 'developer' } : item,
    );
  }
  return JSON.stringify(body);
}

/**
 * The fetch the AI SDK uses for the ChatGPT plan: the local server holds the token, so the SDK's placeholder
 * Authorization header is dropped, and the body is cut down to what plan usage accepts.
 */
export function createChatgptFetch(fetchFn: typeof fetch = (...args) => fetch(...args)): typeof fetch {
  return (input, init) => {
    const headers = new Headers(init?.headers);
    headers.delete('Authorization');
    headers.set('x-bpmn-studio', '1');
    const body = typeof init?.body === 'string' ? toPlanBody(init.body) : init?.body;
    return fetchFn(input, { ...init, headers, body });
  };
}
