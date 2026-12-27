import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { request } from 'node:http';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { listen, createStudioServer } from './server.mjs';
import { startApp } from './testing.mjs';

const post = (body) => ({ method: 'POST', body, headers: { 'content-type': 'application/json' } });

test('serves the app on 127.0.0.1 with the security headers and an SPA fallback', async (t) => {
  const app = await startApp(t);
  const home = await app.send('/', { api: false });
  assert.equal(home.status, 200);
  assert.match(home.text, /<title>app/);
  assert.match(home.headers['content-security-policy'], /connect-src 'self' https: http:\/\/localhost:\* http:\/\/127\.0\.0\.1:\*;/);
  assert.doesNotMatch(home.headers['content-security-policy'], /google|firebase/i);
  assert.equal(home.headers['x-content-type-options'], 'nosniff');
  assert.equal(home.headers['access-control-allow-origin'], undefined);
  assert.equal((await app.send('/some/page', { api: false })).status, 200);
  assert.equal((await app.send('/assets/a.js', { api: false })).headers['content-type'], 'text/javascript; charset=utf-8');
  assert.equal((await app.send('/assets/missing.js', { api: false })).status, 404);
  assert.equal((await app.send('/', { method: 'HEAD', api: false })).status, 200);
});

test('rejects path traversal', async (t) => {
  const app = await startApp(t);
  for (const path of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/%2e%2e%2fsecret.txt', '/..%5csecret.txt', '/%00', '/%zz']) {
    const response = await app.send(path, { api: false });
    assert.equal(response.status, 400, path);
    assert.doesNotMatch(response.text, /outside dist/);
  }
});

test('guards the Host and the custom header', async (t) => {
  const app = await startApp(t);
  const redirected = await app.send('/a?b=1', { host: `localhost:${app.port}`, api: false });
  assert.equal(redirected.status, 302);
  assert.equal(redirected.headers.location, `http://127.0.0.1:${app.port}/a?b=1`);
  assert.equal((await app.send('/api/chatgpt/login', { method: 'POST', host: `localhost:${app.port}` })).status, 403);
  assert.equal((await app.send('/', { host: 'evil.example', api: false })).status, 403);
  assert.equal((await app.send('/api/health', { host: `evil.example:${app.port}` })).status, 403);
  for (const [path, method] of [['/api/health', 'GET'], ['/api/chatgpt/status', 'GET'], ['/api/chatgpt/login', 'POST'], ['/api/chatgpt/logout', 'POST'], ['/api/chatgpt/v1/responses', 'POST']]) {
    assert.equal((await app.send(path, { method, api: false })).status, 403, path);
  }
  assert.equal((await app.send('/api/chatgpt/login', { method: 'OPTIONS', api: false })).headers['access-control-allow-origin'], undefined);
  assert.deepEqual((await app.send('/api/health')).json(), { app: 'bpmn-ai-studio' });
  const unknown = await app.send('/api/nope');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.json().error.code, 'not_found');
  assert.equal(app.fake.calls.length, 0);
});

test('a busy port is refused, never replaced', async (t) => {
  const app = await startApp(t);
  await assert.rejects(listen(createStudioServer({ dataDir: app.data }), app.port), { code: 'EADDRINUSE' });
});

test('forwards to the one fixed upstream with its own headers', async (t) => {
  const app = await startApp(t);
  const signedOut = await app.send('/api/chatgpt/v1/responses', post('{}'));
  assert.equal(signedOut.status, 401);
  assert.equal(signedOut.json().error.code, 'chatgpt_signed_out');
  await app.signIn();
  const ok = await app.send('/api/chatgpt/v1/responses', {
    ...post('{"model":"m"}'),
    headers: { 'content-type': 'application/json', authorization: 'Bearer page', cookie: 'a=1' },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers['content-type'], 'text/event-stream');
  assert.match(ok.text, /response\.completed/);
  const [sent] = app.fake.of('responses');
  assert.equal(sent.init.body, '{"model":"m"}');
  assert.deepEqual(Object.keys(sent.init.headers).sort(), ['accept', 'authorization', 'content-type']);
  assert.equal(sent.init.headers.authorization, 'Bearer access-secret-1');
});

test('passes the upstream status and body through', async (t) => {
  const app = await startApp(t);
  await app.signIn();
  const body = '{"error":{"code":"subscription_sharing_usage_limit_exceeded"}}';
  app.fake.handler = ({ url }) =>
    url === app.fake.endpoints.responses
      ? new Response(body, { status: 429, headers: { 'x-request-id': 'r1', 'access-control-allow-origin': '*' } })
      : undefined;
  const response = await app.send('/api/chatgpt/v1/responses', post('{}'));
  assert.equal(response.status, 429);
  assert.equal(response.text, body);
  assert.equal(response.headers['x-request-id'], 'r1');
  assert.equal(response.headers['access-control-allow-origin'], undefined);
});

test('limits the body and requires JSON', async (t) => {
  const app = await startApp(t);
  await app.signIn();
  assert.equal((await app.send('/api/chatgpt/v1/responses', post('not json'))).status, 400);
  const large = await app.send('/api/chatgpt/v1/responses', post(JSON.stringify({ a: 'x'.repeat(20 * 1024 * 1024) })));
  assert.equal(large.status, 413);
  assert.equal(app.fake.of('responses').length, 0);
});

test('a client that goes away aborts the upstream call; a finished one does not', async (t) => {
  const app = await startApp(t);
  await app.signIn();
  await app.send('/api/chatgpt/v1/responses', post('{}'));
  await sleep(20);
  assert.equal(app.fake.of('responses')[0].init.signal.aborted, false);

  app.fake.handler = ({ url }) =>
    url === app.fake.endpoints.responses
      ? new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('data: 1\n\n')) }))
      : undefined;
  await new Promise((resolve) => {
    const req = request(
      { host: '127.0.0.1', port: app.port, path: '/api/chatgpt/v1/responses', method: 'POST', headers: { 'x-bpmn-studio': '1' } },
      (res) => res.once('data', () => { req.destroy(); resolve(); }),
    );
    req.on('error', () => {});
    req.end('{}');
  });
  const signal = app.fake.of('responses')[1].init.signal;
  for (let i = 0; i < 100 && !signal.aborted; i++) await sleep(10);
  assert.equal(signal.aborted, true);
});

test('the package version matches the app version', async () => {
  const read = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
  const own = await read('./package.json');
  assert.equal(own.version, (await read('../package.json')).version);
  assert.equal(own.dependencies, undefined);
  // Nothing may run on the user's machine at install time; prepack runs only when the package is made.
  assert.deepEqual(Object.keys(own.scripts), ['prepack']);
});
