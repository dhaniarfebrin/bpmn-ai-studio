import crypto from 'node:crypto';
import http from 'node:http';

// In-memory stand-in for the cloud API (api/openapi.yaml), for the cloud e2e specs. A bearer token is
// `e2e:<uid>`; every uid is its own account, so specs isolate themselves by picking a fresh uid.
const PORT = Number(process.env.MOCK_CLOUD_PORT || 8788);
const MAX_BODY = 1_000_000;
const MAX_LIVE = 200;

/** uid -> { seq, diagrams: Map<clientId, record> } */
const accounts = new Map();
/** token -> { id, uid, clientId } (the real server keeps only the hash) */
const shares = new Map();

function account(uid) {
  if (!accounts.has(uid)) accounts.set(uid, { seq: 0, diagrams: new Map() });
  return accounts.get(uid);
}

const meta = (d) => ({ client_id: d.client_id, name: d.name, rev: d.rev, schema_version: d.schema_version, updated_at: d.updated_at, deleted: d.deleted });
const full = (d) => ({ ...meta(d), ...(d.deleted ? {} : { doc: d.doc }) });

function json(res, status, body, headers = {}) {
  res.writeHead(status, {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type, if-match, x-studio-message',
    'access-control-allow-methods': 'GET, PUT, POST, DELETE, OPTIONS',
    'access-control-expose-headers': 'etag',
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(body === undefined ? undefined : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) reject(Object.assign(new Error('too large'), { status: 413 }));
      else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function uidOf(req) {
  const m = /^Bearer e2e:([A-Za-z0-9._-]{1,64})$/.exec(req.headers.authorization || '');
  return m ? m[1] : null;
}

const ID = '[A-Za-z0-9._-]{1,128}';

// Managed AI (api/internal/ai): the same quota rules in memory, the model answered by the mock LLM (e2e/mock-llm-server.mjs).
const LLM = process.env.MOCK_LLM_URL || `http://127.0.0.1:${process.env.MOCK_LLM_PORT || 4321}`;
const AI_LIMIT = 20;
const AI_CALL_CAP = 12;
/** uid -> { limit, messages: Map<messageId, calls> } */
const aiUsers = new Map();
const aiUser = (uid) => {
  if (!aiUsers.has(uid)) aiUsers.set(uid, { limit: AI_LIMIT, messages: new Map() });
  return aiUsers.get(uid);
};
const aiQuota = (u) => ({ limit: u.limit, used: u.messages.size, remaining: Math.max(0, u.limit - u.messages.size) });

async function aiChat(req, res, uid) {
  const u = aiUser(uid);
  const id = req.headers['x-studio-message'];
  if (typeof id !== 'string' || id.length < 8 || id.length > 64) return json(res, 400, { error: 'bad_message_id' });
  const body = await readBody(req);
  let asked = null;
  try {
    asked = JSON.parse(body);
  } catch {
    return json(res, 400, { error: 'bad_request' });
  }
  if (asked?.stream !== true) return json(res, 400, { error: 'stream_required' });
  const calls = u.messages.get(id);
  if (calls === undefined) {
    if (u.messages.size >= u.limit) return json(res, 429, { error: 'quota_exceeded' });
    u.messages.set(id, 1);
  } else if (calls >= AI_CALL_CAP) {
    return json(res, 429, { error: 'message_call_cap' });
  } else {
    u.messages.set(id, calls + 1);
  }
  const upstream = await fetch(`${LLM}/w99/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  if (!upstream.ok) {
    // Like the API: a failed provider call is refunded.
    if (calls === undefined) u.messages.delete(id);
    else u.messages.set(id, calls);
    return json(res, 502, { error: 'upstream_error' });
  }
  res.writeHead(upstream.status, {
    'content-type': upstream.headers.get('content-type') ?? 'text/event-stream',
    'access-control-allow-origin': '*',
    'cache-control': 'no-store',
  });
  res.end(Buffer.from(await upstream.arrayBuffer()));
}

const dropReply = new Set();

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const path = url.pathname;
  if (req.method === 'OPTIONS') return json(res, 204);
  if (path === '/__reset') {
    accounts.clear();
    shares.clear();
    dropReply.clear();
    aiUsers.clear();
    return json(res, 200, { ok: true });
  }
  if (path === '/v1/healthz') return json(res, 200, { status: 'ok' });
  // Test hook: the next PUT of this account is stored, but its reply is never sent (the connection is cut).
  if (path === '/__drop-reply' && req.method === 'GET') return json(res, 200, { pending: dropReply.has(url.searchParams.get('uid') ?? '') });
  if (path === '/__drop-reply' && req.method === 'POST') {
    dropReply.add(url.searchParams.get('uid') ?? '');
    return json(res, 200, { ok: true });
  }

  // Public: the shared document.
  let m = new RegExp('^/v1/shares/([A-Za-z0-9_-]{22})$').exec(path);
  if (m && req.method === 'GET') {
    const share = shares.get(m[1]);
    const d = share && account(share.uid).diagrams.get(share.clientId);
    if (!d || d.deleted) return json(res, 404, { error: 'not found' }, { 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer' });
    return json(res, 200, { name: d.name, rev: d.rev, schema_version: d.schema_version, doc: d.doc, updated_at: d.updated_at }, { 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer' });
  }

  const uid = uidOf(req);
  if (!uid) return json(res, 401, { error: 'unauthorized' }, { 'www-authenticate': 'Bearer' });
  const acc = account(uid);

  // Test hook: lowers the daily message limit of this account so a spec reaches it quickly.
  if (path === '/__ai-limit' && req.method === 'POST') {
    aiUser(uid).limit = Number(url.searchParams.get('limit'));
    return json(res, 200, { ok: true });
  }
  if (path === '/v1/ai/quota' && req.method === 'GET') return json(res, 200, aiQuota(aiUser(uid)));
  if (path === '/v1/ai/chat/completions' && req.method === 'POST') return aiChat(req, res, uid);

  if (path === '/v1/me' && req.method === 'GET') {
    return json(res, 200, { id: uid, email: `${uid}@example.com`, created_at: new Date(0).toISOString() });
  }
  if (path === '/v1/me' && req.method === 'DELETE') {
    accounts.delete(uid);
    for (const [token, s] of shares) if (s.uid === uid) shares.delete(token);
    return json(res, 204);
  }

  if (path === '/v1/diagrams' && req.method === 'GET') {
    const since = url.searchParams.get('since');
    if (since !== null && !/^[0-9]+$/.test(since)) return json(res, 400, { error: 'bad since' });
    const all = [...acc.diagrams.values()];
    const rows = since === null ? all.filter((d) => !d.deleted) : all.filter((d) => d.seq > Number(since));
    rows.sort((a, b) => a.seq - b.seq);
    const cursor = rows.length ? Math.max(...rows.map((d) => d.seq)) : since === null ? 0 : Number(since);
    return json(res, 200, { diagrams: rows.map(meta), cursor: String(cursor) });
  }

  m = new RegExp(`^/v1/diagrams/(${ID})$`).exec(path);
  if (m) {
    const clientId = m[1];
    const d = acc.diagrams.get(clientId);
    if (req.method === 'GET') {
      if (!d || d.deleted) return json(res, 404, { error: 'not found' });
      return json(res, 200, full(d), { etag: `"${d.rev}"` });
    }
    if (req.method === 'DELETE') {
      if (!d || d.deleted) return json(res, 404, { error: 'not found' });
      Object.assign(d, { deleted: true, doc: null, rev: d.rev + 1, seq: ++acc.seq, updated_at: new Date().toISOString() });
      return json(res, 204);
    }
    if (req.method === 'PUT') {
      const match = /^"?(\d+)"?$/.exec(req.headers['if-match'] || '');
      if (!match) return json(res, 428, { error: 'If-Match required' });
      let body;
      try {
        body = JSON.parse(await readBody(req));
      } catch (e) {
        return json(res, e.status === 413 ? 413 : 400, { error: 'bad body' });
      }
      if (!body || typeof body.doc !== 'object' || body.doc === null) return json(res, 400, { error: 'doc required' });
      const rev = Number(match[1]);
      if (!d) {
        if (rev > 0) return json(res, 404, { error: 'not found' });
        if ([...acc.diagrams.values()].filter((x) => !x.deleted).length >= MAX_LIVE) return json(res, 403, { error: 'limit' });
      } else if (d.rev !== rev) {
        return json(res, 409, { error: 'conflict', diagram: full(d) });
      }
      const next = {
        client_id: clientId,
        name: String(body.name ?? '').slice(0, 200),
        rev: (d?.rev ?? 0) + 1,
        schema_version: body.schema_version ?? 1,
        updated_at: new Date().toISOString(),
        deleted: false,
        doc: body.doc,
        seq: ++acc.seq,
      };
      acc.diagrams.set(clientId, next);
      if (dropReply.delete(uid)) return req.socket.destroy();
      return json(res, 200, meta(next), { etag: `"${next.rev}"` });
    }
  }

  m = new RegExp(`^/v1/diagrams/(${ID})/shares$`).exec(path);
  if (m && req.method === 'POST') {
    const d = acc.diagrams.get(m[1]);
    if (!d || d.deleted) return json(res, 404, { error: 'not found' });
    const token = crypto.randomBytes(16).toString('base64url');
    const share = { id: crypto.randomUUID(), uid, clientId: m[1] };
    shares.set(token, share);
    return json(res, 201, { id: share.id, token, created_at: new Date().toISOString(), expires_at: null });
  }

  m = /^\/v1\/shares\/([0-9a-f-]{36})$/.exec(path);
  if (m && req.method === 'DELETE') {
    const entry = [...shares].find(([, s]) => s.id === m[1] && s.uid === uid);
    if (!entry) return json(res, 404, { error: 'not found' });
    shares.delete(entry[0]);
    return json(res, 204);
  }

  return json(res, 404, { error: 'not found' });
}

http
  .createServer((req, res) => {
    handle(req, res).catch(() => json(res, 500, { error: 'mock failure' }));
  })
  .listen(PORT, '127.0.0.1', () => console.log(`mock cloud API on ${PORT}`));
