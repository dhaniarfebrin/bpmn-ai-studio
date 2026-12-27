import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakeOpenAI, PLAN_SCOPES, startApp } from './testing.mjs';

const saved = async (app) => JSON.parse(await readFile(join(app.data, 'chatgpt.json'), 'utf8'));
const status = async (app) => (await app.send('/api/chatgpt/status')).json();
const logout = async (app) => (await app.send('/api/chatgpt/logout', { method: 'POST' })).json();
const respond = (app) => app.send('/api/chatgpt/v1/responses', { method: 'POST', body: '{}' });
const where = (response) => response.headers.location;
const answer = (app, name, response) => (call) => (call.url === app.fake.endpoints[name] ? response(call) : undefined);
const expire = (app) => (app.fake.clock += 3600 * 1000);

test('the first authorize URL registers a new client with PKCE', async (t) => {
  const app = await startApp(t);
  const url = await app.login();
  const query = Object.fromEntries(url.searchParams);
  assert.equal(`${url.origin}${url.pathname}`, app.fake.endpoints.authorize);
  assert.equal(query.client_id, 'dynamic_agent_client');
  assert.equal(query.agent_name_hint, 'BPMN AI Studio');
  assert.equal(query.response_type, 'code');
  assert.equal(query.redirect_uri, `http://127.0.0.1:${app.port}/auth/callback`);
  assert.equal(query.scope, PLAN_SCOPES);
  assert.equal(query.resource, 'https://api.openai.com/v1');
  assert.equal(query.code_challenge_method, 'S256');
  assert.match(query.code_challenge, /^[A-Za-z0-9_-]{43}$/);
  assert.match(query.ext_agent_host_id, /^urn:uuid:[0-9a-f-]{36}$/);
  assert.equal(query.prompt, undefined);
  assert.equal(query.id_token_hint, undefined);
  assert.equal((await app.login()).searchParams.get('ext_agent_host_id'), query.ext_agent_host_id);
});

test('a sign-in exchanges the code, saves a 0600 file and lists the visible models in order', async (t) => {
  const app = await startApp(t);
  const url = await app.login();
  const done = await app.callback({ state: url.searchParams.get('state'), code: 'code-1', client_id: 'oaiapp_1' });
  assert.equal(where(done), '/?chatgpt=connected');
  const [exchange] = app.fake.of('token');
  assert.equal(exchange.form.client_id, 'oaiapp_1');
  assert.equal(exchange.form.redirect_uri, url.searchParams.get('redirect_uri'));
  assert.equal(
    createHash('sha256').update(exchange.form.code_verifier).digest('base64url'),
    url.searchParams.get('code_challenge'),
  );
  assert.equal(exchange.form.client_secret, undefined);
  if (process.platform !== 'win32') {
    assert.equal((await stat(join(app.data, 'chatgpt.json'))).mode & 0o777, 0o600);
    assert.equal((await stat(app.data)).mode & 0o777, 0o700);
  }
  assert.deepEqual(await readdir(app.data), ['chatgpt.json']);
  assert.deepEqual(await status(app), {
    signedIn: true,
    planEnabled: true,
    email: 'user@example.test',
    models: [{ id: 'b-model', label: 'B' }, { id: 'a-model', label: 'A' }],
  });
});

test('no token reaches any response or the console', async (t) => {
  const logged = [];
  for (const name of ['log', 'info', 'warn', 'error', 'debug']) t.mock.method(console, name, (...args) => logged.push(args.join(' ')));
  const app = await startApp(t);
  await app.signIn();
  await status(app);
  await respond(app);
  expire(app);
  await status(app);
  await app.login();
  await logout(app);
  await app.login();
  const everything = app.seen.join('\n') + logged.join('\n');
  assert.doesNotMatch(everything, /access-secret|refresh-secret/);
  assert.doesNotMatch(everything, /eyJ/); // the start of a JWT
});

test('state is checked, single use and expires', async (t) => {
  const app = await startApp(t);
  assert.equal(where(await app.callback({ state: 'x', code: 'c', client_id: 'oaiapp_1' })), '/?chatgpt=error');
  const url = await app.login();
  const query = { state: url.searchParams.get('state'), code: 'c', client_id: 'oaiapp_1' };
  assert.equal(where(await app.callback({ ...query, state: 'wrong' })), '/?chatgpt=error');
  assert.equal(where(await app.callback(query)), '/?chatgpt=connected');
  assert.equal(where(await app.callback(query)), '/?chatgpt=error');
  const late = await app.login();
  app.fake.clock += 10 * 60 * 1000 + 1;
  assert.equal(where(await app.callback({ ...query, state: late.searchParams.get('state') })), '/?chatgpt=error');
  assert.equal(app.fake.of('token').length, 1);
});

test('a declined or failed authorization exchanges nothing', async (t) => {
  const app = await startApp(t);
  for (const [error, result] of [['access_denied', 'denied'], ['server_error', 'error']]) {
    const url = await app.login();
    assert.equal(where(await app.callback({ state: url.searchParams.get('state'), error })), `/?chatgpt=${result}`);
  }
  assert.equal(app.fake.of('token').length, 0);
  assert.equal((await status(app)).signedIn, false);
});

test('a new registration needs an issued client_id', async (t) => {
  const app = await startApp(t);
  for (const clientId of [undefined, 'dynamic_agent_client']) {
    const url = await app.login();
    const query = { state: url.searchParams.get('state'), code: 'c', ...(clientId ? { client_id: clientId } : {}) };
    assert.equal(where(await app.callback(query)), '/?chatgpt=error');
  }
  assert.equal(app.fake.of('token').length, 0);
});

test('reauthorization reuses the client, sends the email hint and rejects another client_id', async (t) => {
  const app = await startApp(t);
  await app.signIn();
  const url = await app.login();
  assert.equal(url.searchParams.get('client_id'), 'oaiapp_1');
  assert.equal(url.searchParams.get('agent_name_hint'), null);
  // The browser opens this URL, so it must not carry the ID token.
  assert.equal(url.searchParams.get('id_token_hint'), null);
  assert.equal(url.searchParams.get('login_hint'), 'user@example.test');
  const state = url.searchParams.get('state');
  assert.equal(where(await app.callback({ state, code: 'c', client_id: 'oaiapp_2' })), '/?chatgpt=error');
  const again = await app.login();
  assert.equal(where(await app.callback({ state: again.searchParams.get('state'), code: 'c' })), '/?chatgpt=connected');
  assert.equal(app.fake.of('token').at(-1).form.client_id, 'oaiapp_1');
});

test('nothing is saved when the ID token does not verify', async (t) => {
  const cases = {
    signature: { idOptions: { badSignature: true } },
    algorithm: { idOptions: { alg: 'HS256' } },
    audience: { claims: { aud: 'someone-else' } },
    issuer: { claims: { iss: 'https://other.test' } },
    expiry: { claims: { exp: 1 } },
    nonce: { claims: { nonce: 'other' } },
    subject: { claims: { sub: '' } },
  };
  for (const [name, change] of Object.entries(cases)) {
    const app = await startApp(t, { fake: Object.assign(fakeOpenAI(), change) });
    assert.equal(where(await app.signIn()), '/?chatgpt=error', name);
    const record = await saved(app);
    assert.deepEqual(Object.keys(record), ['hostId'], name);
  }
});

test('reauthorization must be the same account', async (t) => {
  const app = await startApp(t);
  await app.signIn();
  const before = await saved(app);
  app.fake.claims = { sub: 'user-2' };
  assert.equal(where(await app.signIn()), '/?chatgpt=error');
  assert.deepEqual(await saved(app), before);
});

test('a failed code exchange keeps the issued client id for the next attempt only in memory', async (t) => {
  const app = await startApp(t);
  app.fake.handler = answer(app, 'token', () => Response.json({ error: 'invalid_grant' }, { status: 400 }));
  assert.equal(where(await app.signIn()), '/?chatgpt=error');
  assert.equal((await saved(app)).clientId, undefined);
  assert.equal((await app.login()).searchParams.get('client_id'), 'oaiapp_1');
});

test('without the plan scope the sign-in stays, inference does not, and the next sign-in asks again', async (t) => {
  const app = await startApp(t);
  app.fake.scope = 'openid profile email';
  assert.equal(where(await app.signIn()), '/?chatgpt=noplan');
  assert.deepEqual(await status(app), { signedIn: true, planEnabled: false, email: 'user@example.test', models: [] });
  const response = await respond(app);
  assert.equal(response.status, 403);
  assert.equal(response.json().error.code, 'chatgpt_plan_disabled');
  assert.equal((await app.login()).searchParams.get('prompt'), 'consent');
  await logout(app);
  assert.equal((await app.login()).searchParams.get('prompt'), 'consent');
});

test('refresh happens near expiry, once for concurrent calls, and saves everything together', async (t) => {
  const app = await startApp(t);
  await app.signIn();
  await respond(app);
  assert.equal(app.fake.of('token').length, 1);
  app.fake.clock += 56 * 60 * 1000;
  await Promise.all([respond(app), respond(app), status(app)]);
  const refreshes = app.fake.of('token').slice(1);
  assert.equal(refreshes.length, 1);
  assert.deepEqual(refreshes[0].form, {
    grant_type: 'refresh_token',
    client_id: 'oaiapp_1',
    refresh_token: 'refresh-secret-1',
    resource: 'https://api.openai.com/v1',
  });
  const record = await saved(app);
  assert.equal(record.accessToken, 'access-secret-2');
  assert.equal(record.refreshToken, 'refresh-secret-2');
  assert.equal(record.expiresAt, app.fake.clock + 3600 * 1000);
  assert.equal(app.fake.of('responses').at(-1).init.headers.authorization, 'Bearer access-secret-2');
});

for (const code of ['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused']) {
  test(`a terminal refresh error (${code}) clears the tokens and keeps the registration`, async (t) => {
    const app = await startApp(t);
    await app.signIn();
    expire(app);
    app.fake.handler = answer(app, 'token', () =>
      Response.json(code === 'invalid_grant' ? { error: code } : { error: { code } }, { status: 400 }),
    );
    const response = await respond(app);
    assert.equal(response.status, 401);
    assert.equal(response.json().error.code, 'chatgpt_signed_out');
    const record = await saved(app);
    assert.equal(record.accessToken ?? record.refreshToken ?? record.idToken, undefined);
    assert.equal(record.clientId, 'oaiapp_1');
    assert.equal(record.sub, 'user-1');
    assert.equal(record.email, 'user@example.test');
    assert.ok(record.hostId);
    assert.equal((await status(app)).signedIn, false);
  });
}

test('a refresh lost to another server on the same folder uses the token that one saved', async (t) => {
  const app = await startApp(t);
  await app.signIn();
  expire(app);
  const winner = { ...(await saved(app)), accessToken: 'access-secret-won', refreshToken: 'refresh-secret-won', expiresAt: app.fake.clock + 3600 * 1000 };
  app.fake.handler = answer(app, 'token', async () => {
    await writeFile(join(app.data, 'chatgpt.json'), JSON.stringify(winner));
    return Response.json({ error: { code: 'refresh_token_reused' } }, { status: 400 });
  });
  assert.equal((await respond(app)).status, 200);
  assert.equal(app.fake.of('responses').at(-1).init.headers.authorization, 'Bearer access-secret-won');
  assert.deepEqual(await saved(app), winner);
});

test('a network or 5xx refresh error keeps the credentials', async (t) => {
  const app = await startApp(t);
  await app.signIn();
  const before = await saved(app);
  expire(app);
  for (const failure of [() => new Response('', { status: 503 }), () => Promise.reject(new TypeError('offline'))]) {
    app.fake.handler = answer(app, 'token', failure);
    const response = await respond(app);
    assert.equal(response.status, 503);
    assert.deepEqual(await saved(app), before);
    assert.equal((await status(app)).signedIn, true);
  }
});

test('sign-out revokes, then keeps only the registration', async (t) => {
  const app = await startApp(t);
  await app.signIn();
  assert.deepEqual(await logout(app), { revoked: true });
  assert.deepEqual(app.fake.of('revoke')[0].form, {
    token: 'refresh-secret-1',
    token_type_hint: 'refresh_token',
    client_id: 'oaiapp_1',
  });
  const record = await saved(app);
  assert.equal(record.accessToken ?? record.refreshToken ?? record.idToken, undefined);
  assert.equal(record.clientId, 'oaiapp_1');
  assert.ok(record.hostId);
  const url = await app.login();
  assert.equal(url.searchParams.get('id_token_hint'), null);
  assert.equal(url.searchParams.get('client_id'), 'oaiapp_1');
});

test('an unconfirmed revocation is retried, reported and still signs out locally', async (t) => {
  const app = await startApp(t);
  await app.signIn();
  app.fake.handler = answer(app, 'revoke', () => new Response('', { status: 502 }));
  assert.deepEqual(await logout(app), { revoked: false });
  assert.equal(app.fake.of('revoke').length, 3);
  assert.equal((await status(app)).signedIn, false);
});

test('a sign-out during a refresh leaves no token behind', async (t) => {
  const app = await startApp(t);
  await app.signIn();
  expire(app);
  let release;
  const held = new Promise((resolve) => (release = resolve));
  app.fake.handler = answer(app, 'token', async () => {
    await held;
    return Response.json({ access_token: 'access-secret-late', refresh_token: 'refresh-secret-late', expires_in: 3600 });
  });
  const request = respond(app);
  while (app.fake.of('token').length < 2) await new Promise((resolve) => setTimeout(resolve, 5));
  const out = logout(app);
  release();
  await Promise.all([request, out]);
  const record = await saved(app);
  assert.equal(record.accessToken ?? record.refreshToken, undefined);
  assert.equal(app.fake.of('revoke')[0].form.token, 'refresh-secret-late');
});

test('a request during the revoke call cannot refresh the token back', async (t) => {
  const app = await startApp(t);
  await app.signIn();
  expire(app);
  let release;
  const held = new Promise((resolve) => (release = resolve));
  app.fake.handler = answer(app, 'revoke', async () => {
    await held;
    return new Response(null, { status: 200 });
  });
  const out = logout(app);
  while (app.fake.of('revoke').length < 1) await new Promise((resolve) => setTimeout(resolve, 5));
  const during = await status(app);
  release();
  assert.deepEqual(await out, { revoked: true });
  assert.equal(during.signedIn, false);
  assert.equal(app.fake.of('token').length, 1);
  const record = await saved(app);
  assert.equal(record.accessToken ?? record.refreshToken, undefined);
});
