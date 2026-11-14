import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, type SharedResult } from './apiClient';
import { loadSharedView } from './sharedView';
import { corpusGraph } from '../testing/layoutCorpus';
import { sharedTokenFromPath } from '../../features/cloud/sharedPath';

const TOKEN = 'AAAAAAAAAAAAAAAAAAAAAA';
const api = (res: SharedResult | Error) => ({
  getSharedDiagram: async () => {
    if (res instanceof Error) throw res;
    return res;
  },
});
const shared = (doc: unknown): SharedResult => ({ kind: 'ok', shared: { name: 'Order', rev: 1, schema_version: 1, doc, updated_at: 'x' } });

afterEach(() => localStorage.clear());

describe('loadSharedView', () => {
  it('renders a valid shared graph to XML and writes nothing to storage', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const view = await loadSharedView(api(shared({ name: 'Order flow', richGraph: corpusGraph(1) })), TOKEN);
    expect(view.kind).toBe('ok');
    if (view.kind === 'ok') {
      expect(view.name).toBe('Order flow');
      expect(view.xml).toContain('<bpmn:definitions');
    }
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
  });

  it.each([
    ['not an object', 'nope'],
    ['no graph and no chat', { name: 'x' }],
    ['a graph that fails the schema', { richGraph: { nodes: 'bad' } }],
    ['null', null],
  ])('reports invalid for %s', async (_label, doc) => {
    expect((await loadSharedView(api(shared(doc)), TOKEN)).kind).toBe('invalid');
  });

  it('passes 404 and 429 through and maps a thrown fetch to network', async () => {
    expect(await loadSharedView(api({ kind: 'notFound' }), TOKEN)).toEqual({ kind: 'notFound' });
    expect(await loadSharedView(api({ kind: 'rateLimited' }), TOKEN)).toEqual({ kind: 'rateLimited' });
    expect(await loadSharedView(api(new TypeError('offline')), TOKEN)).toEqual({ kind: 'network' });
  });
});

describe('sharedTokenFromPath', () => {
  it('matches only /s/<22 url-safe characters>', () => {
    expect(sharedTokenFromPath(`/s/${TOKEN}`)).toBe(TOKEN);
    expect(sharedTokenFromPath(`/s/${TOKEN}/`)).toBe(TOKEN);
    for (const p of ['/', '/s/', '/s/short', `/s/${TOKEN}x`, `/x/s/${TOKEN}`, `/s/${TOKEN}/extra`]) expect(sharedTokenFromPath(p)).toBeNull();
  });
});

describe('api client share calls', () => {
  const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });

  it('getSharedDiagram sends no credentials and never asks for a token', async () => {
    const getToken = vi.fn(async () => 'secret');
    const fetchFn = vi.fn(async () => json(200, { name: 'n', rev: 1, schema_version: 1, doc: {}, updated_at: 'x' }));
    const c = createApiClient('https://api.test', getToken, fetchFn as unknown as typeof fetch);
    expect((await c.getSharedDiagram(TOKEN)).kind).toBe('ok');
    expect(getToken).not.toHaveBeenCalled();
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://api.test/v1/shares/${TOKEN}`);
    expect(new Headers(init.headers).has('Authorization')).toBe(false);
    expect(init.credentials).toBe('omit');
  });

  it('getSharedDiagram maps 404, 429 and other failures', async () => {
    const make = (status: number) => createApiClient('https://api.test', async () => null, (async () => json(status)) as unknown as typeof fetch);
    expect(await make(404).getSharedDiagram(TOKEN)).toEqual({ kind: 'notFound' });
    expect(await make(429).getSharedDiagram(TOKEN)).toEqual({ kind: 'rateLimited' });
    await expect(make(500).getSharedDiagram(TOKEN)).rejects.toMatchObject({ status: 500 });
  });

  it('createShare posts with the bearer token and returns the token once', async () => {
    const created = { id: 'i', token: TOKEN, created_at: 'x', expires_at: null };
    const fetchFn = vi.fn(async () => json(201, created));
    const c = createApiClient('https://api.test', async () => 'tok', fetchFn as unknown as typeof fetch);
    expect(await c.createShare('d 1')).toEqual(created);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/v1/diagrams/d%201/shares');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer tok');
  });

  it('createShare returns null for 404 and throws on other errors; revokeShare treats 404 as done', async () => {
    const make = (status: number) => createApiClient('https://api.test', async () => 'tok', (async () => json(status)) as unknown as typeof fetch);
    expect(await make(404).createShare('d')).toBeNull();
    await expect(make(401).createShare('d')).rejects.toMatchObject({ status: 401 });
    await expect(make(204).revokeShare('i')).resolves.toBeUndefined();
    await expect(make(404).revokeShare('i')).resolves.toBeUndefined();
    await expect(make(500).revokeShare('i')).rejects.toMatchObject({ status: 500 });
  });
});
