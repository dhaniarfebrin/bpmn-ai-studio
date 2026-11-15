/** Wire shapes of api/openapi.yaml. */
export interface DiagramMeta {
  client_id: string;
  name: string;
  rev: number;
  schema_version: number;
  updated_at: string;
  deleted: boolean;
}
export interface ServerDiagram extends DiagramMeta {
  doc?: unknown;
}

export type PutResult =
  | { kind: 'ok'; meta: DiagramMeta }
  | { kind: 'conflict'; diagram: ServerDiagram }
  | { kind: 'limit' } // 403: 200 live diagrams
  | { kind: 'tooLarge' } // 413: over 1 MB
  | { kind: 'missing' }; // 404: rev above 0 but the server has no such diagram

export interface ShareCreated {
  id: string;
  /** Shown once: the server keeps only its hash. */
  token: string;
  created_at: string;
  expires_at: string | null;
}

export interface SharedDocument {
  name: string;
  rev: number;
  schema_version: number;
  doc: unknown;
  updated_at: string;
}

export type SharedResult =
  | { kind: 'ok'; shared: SharedDocument }
  | { kind: 'notFound' } // unknown, revoked, expired or deleted: the server does not say which
  | { kind: 'rateLimited' };

const KEEPALIVE_MAX_BYTES = 60000;

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`API ${status}`);
    this.status = status;
  }
}

export interface ApiClient {
  list(since?: string): Promise<{ diagrams: DiagramMeta[]; cursor: string }>;
  get(clientId: string): Promise<ServerDiagram | null>;
  /** `keepalive` lets the request outlive the page; the browser refuses it for bodies over about 64 KB, so then it is dropped. */
  put(clientId: string, rev: number, body: { name: string; doc: unknown }, opts?: { keepalive?: boolean }): Promise<PutResult>;
  /** Deleting what the server no longer has counts as done. */
  remove(clientId: string): Promise<void>;
  /** Owner only. Null when the diagram is not on the server (yet). */
  createShare(clientId: string, expiresAt?: string): Promise<ShareCreated | null>;
  /** Revoking what is already gone counts as done. */
  revokeShare(shareId: string): Promise<void>;
  /** Public: sends no credentials and never asks for a token. */
  getSharedDiagram(token: string): Promise<SharedResult>;
}

/** What the sync engine uses; the share calls stay out of its fakes. */
export type SyncApi = Pick<ApiClient, 'list' | 'get' | 'put' | 'remove'>;

export function createApiClient(baseUrl: string, getToken: () => Promise<string | null>, fetchFn: typeof fetch = (...args) => fetch(...args)): ApiClient {
  async function call(path: string, init: RequestInit = {}): Promise<Response> {
    const token = await getToken();
    if (!token) throw new ApiError(401);
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    return fetchFn(`${baseUrl}/v1${path}`, { ...init, headers });
  }
  const path = (id: string) => `/diagrams/${encodeURIComponent(id)}`;
  return {
    async list(since) {
      const res = await call(since === undefined ? '/diagrams' : `/diagrams?since=${encodeURIComponent(since)}`);
      if (!res.ok) throw new ApiError(res.status);
      return (await res.json()) as { diagrams: DiagramMeta[]; cursor: string };
    },
    async get(clientId) {
      const res = await call(path(clientId));
      if (res.status === 404) return null;
      if (!res.ok) throw new ApiError(res.status);
      return (await res.json()) as ServerDiagram;
    },
    async put(clientId, rev, body, opts) {
      const json = JSON.stringify({ name: body.name, schema_version: 1, doc: body.doc });
      const keepalive = opts?.keepalive === true && new Blob([json]).size < KEEPALIVE_MAX_BYTES;
      const res = await call(path(clientId), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'If-Match': `"${rev}"` },
        body: json,
        ...(keepalive ? { keepalive: true } : {}),
      });
      if (res.ok) return { kind: 'ok', meta: (await res.json()) as DiagramMeta };
      if (res.status === 409) return { kind: 'conflict', diagram: ((await res.json()) as { diagram: ServerDiagram }).diagram };
      if (res.status === 403) return { kind: 'limit' };
      if (res.status === 413) return { kind: 'tooLarge' };
      if (res.status === 404) return { kind: 'missing' };
      throw new ApiError(res.status);
    },
    async remove(clientId) {
      const res = await call(path(clientId), { method: 'DELETE' });
      if (!res.ok && res.status !== 404) throw new ApiError(res.status);
    },
    async createShare(clientId, expiresAt) {
      const res = await call(`${path(clientId)}/shares`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(expiresAt ? { expires_at: expiresAt } : {}),
      });
      if (res.status === 404) return null;
      if (!res.ok) throw new ApiError(res.status);
      return (await res.json()) as ShareCreated;
    },
    async revokeShare(shareId) {
      const res = await call(`/shares/${encodeURIComponent(shareId)}`, { method: 'DELETE' });
      if (!res.ok && res.status !== 404) throw new ApiError(res.status);
    },
    async getSharedDiagram(token) {
      const res = await fetchFn(`${baseUrl}/v1/shares/${encodeURIComponent(token)}`, { credentials: 'omit' });
      if (res.status === 404) return { kind: 'notFound' };
      if (res.status === 429) return { kind: 'rateLimited' };
      if (!res.ok) throw new ApiError(res.status);
      return { kind: 'ok', shared: (await res.json()) as SharedDocument };
    },
  };
}
