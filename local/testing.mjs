// Fake OpenAI and a running local server for the tests. Not published.
import { createSign, generateKeyPairSync } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStudioServer, listen } from './server.mjs';

export const PLAN_SCOPES = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const ISSUER = 'https://auth.test';
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const otherKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

export function idToken(claims, { badSignature = false, alg = 'RS256' } = {}) {
  const signed = `${part({ alg, kid: 'k1' })}.${part(claims)}`;
  const signature = createSign('RSA-SHA256').update(signed).sign((badSignature ? otherKeys : keys).privateKey);
  return `${signed}.${signature.toString('base64url')}`;
}

export function fakeOpenAI() {
  const fake = {
    calls: [],
    clock: Date.now(),
    scope: PLAN_SCOPES,
    claims: {},
    token: {},
    idOptions: {},
    issued: 0,
    nonce: '',
    clientId: '',
    // Set by a test to answer a route itself; return undefined to keep the default.
    handler: null,
    endpoints: {
      issuer: ISSUER,
      authorize: `${ISSUER}/authorize`,
      token: `${ISSUER}/token`,
      revoke: `${ISSUER}/revoke`,
      jwks: `${ISSUER}/jwks`,
      models: `${ISSUER}/models`,
      responses: `${ISSUER}/responses`,
    },
    of: (name) => fake.calls.filter((call) => call.url === fake.endpoints[name]),
  };
  fake.fetch = async (url, init = {}) => {
    const form = typeof init.body === 'string' && url.match(/\/(token|revoke)$/) ? Object.fromEntries(new URLSearchParams(init.body)) : null;
    const call = { url, init, form };
    fake.calls.push(call);
    const own = await fake.handler?.(call);
    if (own) return own;
    if (url === fake.endpoints.jwks) {
      return Response.json({ keys: [{ ...keys.publicKey.export({ format: 'jwk' }), kid: 'k1' }] });
    }
    if (url === fake.endpoints.token) {
      fake.issued++;
      const tokens = {
        access_token: `access-secret-${fake.issued}`,
        refresh_token: `refresh-secret-${fake.issued}`,
        expires_in: 3600,
        scope: fake.scope,
        ...fake.token,
      };
      if (form.grant_type === 'authorization_code') {
        tokens.id_token = idToken(
          {
            iss: ISSUER,
            aud: form.client_id,
            sub: 'user-1',
            email: 'user@example.test',
            nonce: fake.nonce,
            exp: Math.floor(fake.clock / 1000) + 600,
            ...fake.claims,
          },
          fake.idOptions,
        );
      }
      return Response.json(tokens);
    }
    if (url === fake.endpoints.models) {
      return Response.json({
        models: [
          { slug: 'b-model', display_name: 'B', visibility: 'list' },
          { slug: 'hidden', display_name: 'H', visibility: 'hide' },
          { slug: 'a-model', display_name: 'A', visibility: 'list' },
        ],
      });
    }
    if (url === fake.endpoints.revoke) return new Response(null, { status: 200 });
    if (url === fake.endpoints.responses) {
      return new Response('data: {"type":"response.completed"}\n\n', { headers: { 'content-type': 'text/event-stream' } });
    }
    throw new Error(`unexpected call: ${url}`);
  };
  return fake;
}

export async function startApp(t, { fake = fakeOpenAI(), dataDir } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'bpmn-studio-test-'));
  const data = dataDir ?? join(root, 'data');
  const dist = join(root, 'dist');
  await mkdir(join(dist, 'assets'), { recursive: true });
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>app</title>');
  await writeFile(join(dist, 'assets', 'a.js'), 'export {}');
  await writeFile(join(root, 'secret.txt'), 'outside dist');
  const server = createStudioServer({
    dataDir: data,
    distDir: dist,
    endpoints: fake.endpoints,
    fetch: fake.fetch,
    now: () => fake.clock,
    retryMs: 1,
  });
  const port = await listen(server, 0);
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await rm(root, { recursive: true, force: true });
  });

  const seen = [];
  const send = (path, { method = 'GET', headers = {}, body, host = `127.0.0.1:${port}`, api = true } = {}) =>
    new Promise((resolve, reject) => {
      const req = request(
        { host: '127.0.0.1', port, path, method, headers: { host, ...(api ? { 'x-bpmn-studio': '1' } : {}), ...headers } },
        (res) => {
          let text = '';
          res.on('data', (chunk) => (text += chunk));
          res.on('end', () => {
            seen.push(JSON.stringify(res.headers) + text);
            const json = () => JSON.parse(text);
            resolve({ status: res.statusCode, headers: res.headers, text, json });
          });
        },
      );
      req.on('error', reject);
      req.end(body);
    });

  async function login() {
    const url = new URL((await send('/api/chatgpt/login', { method: 'POST' })).json().url);
    fake.nonce = url.searchParams.get('nonce');
    return url;
  }
  const callback = (query) => send(`/auth/callback?${new URLSearchParams(query)}`, { api: false });
  async function signIn(clientId = 'oaiapp_1') {
    const url = await login();
    return callback({ state: url.searchParams.get('state'), code: 'code-1', client_id: clientId });
  }

  return { fake, port, data, send, login, callback, signIn, seen };
}
