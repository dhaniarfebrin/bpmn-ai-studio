// Sign in with ChatGPT for a public client on this laptop (PKCE, no secret).
// https://developers.openai.com/siwc/token-sharing-open-source/sign-in
// Tokens stay in this process and in the store: nothing here returns or logs one.
import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';

export const OPENAI_ENDPOINTS = {
  issuer: 'https://auth.openai.com',
  authorize: 'https://auth.openai.com/api/accounts/authorize',
  token: 'https://auth.openai.com/api/accounts/oauth/token',
  revoke: 'https://auth.openai.com/api/accounts/oauth/revoke',
  jwks: 'https://auth.openai.com/.well-known/jwks.json',
  models: 'https://api.openai.com/v1/models',
  responses: 'https://api.openai.com/v1/responses',
};

const RESOURCE = 'https://api.openai.com/v1';
const SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const NEW_CLIENT = 'dynamic_agent_client';
const ATTEMPT_MS = 10 * 60 * 1000;
const REFRESH_EARLY_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 15 * 1000;
const REVOKE_ATTEMPTS = 3;
const TERMINAL_REFRESH = new Set([
  'invalid_grant',
  'invalid_refresh_token',
  'token_expired',
  'refresh_token_expired',
  'refresh_token_invalidated',
  'refresh_token_reused',
]);

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const signedOut = () => new ApiError(401, 'chatgpt_signed_out', 'Sign in with ChatGPT again.');
const unreachable = () => new ApiError(503, 'chatgpt_unreachable', 'OpenAI could not be reached. Try again.');

const random = () => randomBytes(32).toString('base64url');
const hasPlan = (record) => Boolean(record.scopes?.includes(PLAN_SCOPE));
const withoutTokens = ({ idToken: _i, accessToken: _a, refreshToken: _r, expiresAt: _e, ...kept }) => kept;

export function createOAuth({ store, endpoints = OPENAI_ENDPOINTS, fetch: fetchFn = fetch, now = Date.now, retryMs = 500 }) {
  let pending = null;
  // The issued client id of a registration whose code exchange failed: the next attempt reuses it.
  let retainedClientId = null;
  let refreshing = null;
  // The sign-out that is clearing the saved tokens; a new session waits for it, so it cannot refresh them back.
  let clearing = null;
  let signOuts = 0;
  // Bumped by sign-in and sign-out, so a refresh that was in flight cannot write old tokens back.
  let generation = 0;

  const call = (url, init) => fetchFn(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const postForm = (url, fields) =>
    call(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams(fields).toString(),
    });

  async function login(redirectUri) {
    let record = await store.load();
    if (!record.hostId) {
      record = { ...record, hostId: `urn:uuid:${randomUUID()}` };
      await store.save(record);
    }
    const clientId = record.clientId ?? retainedClientId;
    const attempt = { state: random(), nonce: random(), verifier: random(), redirectUri, clientId, expiresAt: now() + ATTEMPT_MS };
    const url = new URL(endpoints.authorize);
    url.search = new URLSearchParams({
      client_id: clientId ?? NEW_CLIENT,
      ...(clientId ? {} : { agent_name_hint: 'BPMN AI Studio' }),
      ext_agent_host_id: record.hostId,
      // No id_token_hint: the browser opens this URL and would keep the token in its history.
      ...(clientId && record.email ? { login_hint: record.email } : {}),
      // A returning sign-in shows no consent screen, so plan use could never be allowed after a decline.
      ...(record.clientId && record.scopes && !hasPlan(record) ? { prompt: 'consent' } : {}),
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: SCOPE,
      resource: RESOURCE,
      state: attempt.state,
      nonce: attempt.nonce,
      code_challenge: createHash('sha256').update(attempt.verifier).digest('base64url'),
      code_challenge_method: 'S256',
    }).toString();
    pending = attempt;
    return url.toString();
  }

  async function verifyIdToken(token, clientId, nonce) {
    const [head, body, signature] = String(token).split('.');
    const header = JSON.parse(Buffer.from(head, 'base64url').toString());
    if (header.alg !== 'RS256') throw new Error('id token: unexpected algorithm');
    const response = await call(endpoints.jwks);
    if (!response.ok) throw new Error('id token: keys unavailable');
    const jwk = (await response.json()).keys?.find((key) => key.kid === header.kid && key.kty === 'RSA');
    if (!jwk) throw new Error('id token: unknown key');
    const signed = Buffer.from(`${head}.${body}`);
    const key = createPublicKey({ key: jwk, format: 'jwk' });
    if (!verify('RSA-SHA256', signed, key, Buffer.from(signature ?? '', 'base64url'))) {
      throw new Error('id token: bad signature');
    }
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString());
    const audience = [claims.aud].flat();
    if (claims.iss !== endpoints.issuer) throw new Error('id token: wrong issuer');
    if (!audience.includes(clientId)) throw new Error('id token: wrong audience');
    if (!(claims.exp * 1000 > now())) throw new Error('id token: expired');
    if (claims.nonce !== nonce) throw new Error('id token: wrong nonce');
    if (typeof claims.sub !== 'string' || !claims.sub) throw new Error('id token: no subject');
    return claims;
  }

  /** Returns 'connected' | 'denied' | 'noplan' | 'error'; nothing about why leaves this function. */
  async function callback(params) {
    const attempt = pending;
    if (!attempt || params.get('state') !== attempt.state) return 'error';
    pending = null;
    if (now() > attempt.expiresAt) return 'error';
    const error = params.get('error');
    if (error) return error === 'access_denied' ? 'denied' : 'error';
    const returned = params.get('client_id');
    if (attempt.clientId && returned && returned !== attempt.clientId) return 'error';
    const clientId = attempt.clientId ?? returned;
    const code = params.get('code');
    if (!clientId || clientId === NEW_CLIENT || !code) return 'error';
    try {
      const response = await postForm(endpoints.token, {
        grant_type: 'authorization_code',
        client_id: clientId,
        code,
        code_verifier: attempt.verifier,
        redirect_uri: attempt.redirectUri,
        resource: RESOURCE,
      });
      if (!response.ok) {
        retainedClientId = clientId;
        return 'error';
      }
      const tokens = await response.json();
      if (!tokens.access_token) return 'error';
      const claims = await verifyIdToken(tokens.id_token, clientId, attempt.nonce);
      const saved = await store.load();
      if (saved.sub && saved.clientId === clientId && saved.sub !== claims.sub) return 'error';
      const record = {
        hostId: saved.hostId,
        clientId,
        sub: claims.sub,
        email: typeof claims.email === 'string' ? claims.email : null,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token ?? null,
        expiresAt: now() + (Number(tokens.expires_in) || 3600) * 1000,
        scopes: String(tokens.scope ?? '').split(' ').filter(Boolean),
      };
      generation++;
      await store.save(record);
      return hasPlan(record) ? 'connected' : 'noplan';
    } catch {
      return 'error';
    }
  }

  async function refresh(record) {
    const started = generation;
    let response;
    let body;
    try {
      response = await postForm(endpoints.token, {
        grant_type: 'refresh_token',
        client_id: record.clientId,
        refresh_token: record.refreshToken,
        resource: RESOURCE,
      });
      body = await response.json().catch(() => ({}));
    } catch {
      throw unreachable();
    }
    if (started !== generation) throw signedOut();
    if (!response.ok) {
      const code = body.error?.code ?? body.error ?? body.code;
      if (!TERMINAL_REFRESH.has(code)) throw unreachable();
      // Another server on the same data folder may have rotated the token first: use its result, never clear it.
      const latest = await store.load();
      if (latest.accessToken && latest.refreshToken !== record.refreshToken) return latest;
      await store.save(withoutTokens(record));
      throw signedOut();
    }
    if (!body.access_token) throw unreachable();
    const next = {
      ...record,
      accessToken: body.access_token,
      refreshToken: body.refresh_token ?? record.refreshToken,
      expiresAt: now() + (Number(body.expires_in) || 3600) * 1000,
      scopes: body.scope ? String(body.scope).split(' ').filter(Boolean) : record.scopes,
    };
    await store.save(next);
    return next;
  }

  /** The saved record with a usable access token, refreshed when it has under five minutes left. */
  async function session() {
    await clearing?.catch(() => {});
    const seen = signOuts;
    const record = await store.load();
    if (seen !== signOuts || !record.accessToken) throw signedOut();
    if (record.expiresAt - now() >= REFRESH_EARLY_MS) return record;
    if (record.refreshToken) {
      // Refresh tokens rotate: one refresh at a time, everyone waits for it.
      refreshing ??= refresh(record).finally(() => {
        refreshing = null;
      });
      try {
        return await refreshing;
      } catch (error) {
        // OpenAI unreachable: the current token still works until it really expires.
        if (error.code !== 'chatgpt_unreachable' || record.expiresAt <= now()) throw error;
        return record;
      }
    }
    if (record.expiresAt <= now()) throw signedOut();
    return record;
  }

  async function accessToken() {
    const record = await session();
    if (!hasPlan(record)) throw new ApiError(403, 'chatgpt_plan_disabled', 'ChatGPT plan use is not allowed for this app.');
    return record.accessToken;
  }

  async function models(token) {
    try {
      const response = await call(endpoints.models, { headers: { authorization: `Bearer ${token}` } });
      if (!response.ok) return [];
      return (await response.json()).models
        .filter((model) => model.visibility === 'list')
        .map((model) => ({ id: model.slug, label: model.display_name || model.slug }));
    } catch {
      return [];
    }
  }

  async function status() {
    let record;
    try {
      record = await session();
    } catch (error) {
      record = await store.load();
      // Unreachable with an expired token: still signed in, the credentials are kept.
      if (error.code !== 'chatgpt_unreachable') return { signedIn: false, planEnabled: false, email: null, models: [] };
      return { signedIn: true, planEnabled: hasPlan(record), email: record.email ?? null, models: [] };
    }
    const planEnabled = hasPlan(record);
    return { signedIn: true, planEnabled, email: record.email ?? null, models: planEnabled ? await models(record.accessToken) : [] };
  }

  async function revoke(record) {
    for (let attempt = 1; attempt <= REVOKE_ATTEMPTS; attempt++) {
      try {
        const response = await postForm(endpoints.revoke, {
          token: record.refreshToken,
          token_type_hint: 'refresh_token',
          client_id: record.clientId,
        });
        if (response.ok) return true;
        if (response.status < 500) return false;
      } catch {
        // network failure: try again
      }
      if (attempt < REVOKE_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, retryMs * attempt));
    }
    return false;
  }

  /** Removes the saved tokens and returns the record that still has them, for the revoke call. */
  async function clearTokens() {
    await refreshing?.catch(() => {});
    generation++;
    const record = await store.load();
    if (record.accessToken || record.refreshToken) await store.save(withoutTokens(record));
    return record;
  }

  async function logout() {
    pending = null;
    signOuts++;
    clearing = clearTokens();
    const record = await clearing;
    return { revoked: record.refreshToken ? await revoke(record) : !record.accessToken };
  }

  return { login, callback, status, logout, accessToken };
}
