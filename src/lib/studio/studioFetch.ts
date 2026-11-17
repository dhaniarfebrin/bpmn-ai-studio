/** Where the Studio proxy lives and how to sign a request; set by the cloud runtime (src/lib may not import it). */
export interface StudioSource {
  apiUrl: string;
  getToken: () => Promise<string | null>;
}

let source: StudioSource | null = null;

export function setStudioSource(next: StudioSource | null): void {
  source = next;
}

export function getStudioSource(): StudioSource | null {
  return source;
}

export class StudioSignedOutError extends Error {
  readonly status = 401;
  constructor() {
    super('Not signed in.');
  }
}

/**
 * The fetch the AI SDK uses for Studio: the Firebase ID token is the only credential (the SDK's own
 * Authorization header is replaced), the chat's message id when one is given (else a fresh one per call), thinking off. No user API key exists on
 * this path, so none can be sent.
 */
export function createStudioFetch(
  getToken: () => Promise<string | null>,
  fetchFn: typeof fetch = (...args) => fetch(...args),
  messageId?: string,
): typeof fetch {
  return async (input, init) => {
    const token = await getToken();
    if (!token) throw new StudioSignedOutError();
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${token}`);
    headers.set('X-Studio-Message', messageId ?? crypto.randomUUID());
    let body = init?.body;
    if (typeof body === 'string') body = JSON.stringify({ ...JSON.parse(body), thinking: { type: 'disabled' } });
    return fetchFn(input, { ...init, headers, body });
  };
}
