// The local app server: the built app, the ChatGPT sign-in and one forwarded AI endpoint. 127.0.0.1 only.
// No CORS headers anywhere: every /api request needs a custom header, so no other site can call it.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { ApiError, createOAuth, OPENAI_ENDPOINTS } from './oauth.mjs';
import { createStore, defaultDataDir } from './store.mjs';

export const APP_ID = 'bpmn-ai-studio';
export const DEFAULT_PORT = 4141;
const MAX_BODY = 20 * 1024 * 1024;
const DIST = join(dirname(fileURLToPath(import.meta.url)), 'dist');

// public/_headers without the Google and Firebase hosts. connect-src keeps https: for API keys and
// adds this computer over http, where a router such as 9router or Ollama listens.
const SECURITY_HEADERS = {
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.wasm': 'application/wasm',
};

// Upstream headers that describe the encoded or hop-by-hop response, not the bytes sent on.
const DROPPED = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive', 'set-cookie']);

function send(res, status, body, headers = {}) {
  res.writeHead(status, headers);
  res.end(body);
}

const sendJson = (res, status, value) =>
  send(res, status, JSON.stringify(value), { 'content-type': TYPES['.json'], 'cache-control': 'no-store' });

const sendError = (res, status, code, message) => sendJson(res, status, { error: { code, message } });

const redirect = (res, location) => send(res, 302, '', { location, 'cache-control': 'no-store' });

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    // Keep reading past the limit (without keeping it), so the client gets the answer.
    if (size <= MAX_BODY) chunks.push(chunk);
  }
  if (size > MAX_BODY) throw new ApiError(413, 'request_too_large', 'The request is too large.');
  return Buffer.concat(chunks).toString('utf8');
}

const isFile = async (path) => (await stat(path).catch(() => null))?.isFile() ?? false;

async function serveStatic(req, res, distDir, pathname) {
  let path;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    return send(res, 400, 'Bad request');
  }
  if (path.includes('\0') || path.split(/[/\\]/).includes('..')) return send(res, 400, 'Bad request');
  const root = resolve(distDir);
  let file = resolve(root, `.${path}`);
  if (file !== root && !file.startsWith(root + sep)) return send(res, 400, 'Bad request');
  if (!(await isFile(file))) {
    const index = join(file, 'index.html');
    if (await isFile(index)) file = index;
    else if (!extname(path)) file = join(root, 'index.html');
    else return send(res, 404, 'Not found');
  }
  let body;
  try {
    body = await readFile(file);
  } catch {
    return send(res, 404, 'The app is not built.');
  }
  const type = TYPES[extname(file)] ?? 'application/octet-stream';
  res.writeHead(200, {
    'content-type': type,
    'content-length': body.length,
    ...(type === TYPES['.html'] ? { 'cache-control': 'no-cache' } : {}),
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

export function createStudioServer({
  dataDir = defaultDataDir(),
  distDir = DIST,
  endpoints = OPENAI_ENDPOINTS,
  fetch: fetchFn = fetch,
  now,
  retryMs,
} = {}) {
  const oauth = createOAuth({ store: createStore(dataDir), endpoints, fetch: fetchFn, now, retryMs });

  async function forward(req, res) {
    const abort = new AbortController();
    // 'close' on the response: the request's own 'close' fires as soon as its body is read.
    res.on('close', () => {
      if (!res.writableFinished) abort.abort();
    });
    const token = await oauth.accessToken();
    const body = await readBody(req);
    try {
      JSON.parse(body);
    } catch {
      throw new ApiError(400, 'invalid_request', 'The body is not JSON.');
    }
    let upstream;
    try {
      upstream = await fetchFn(endpoints.responses, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          accept: req.headers.accept ?? 'text/event-stream',
        },
        body,
        signal: abort.signal,
      });
    } catch {
      if (abort.signal.aborted) return;
      throw new ApiError(502, 'chatgpt_unreachable', 'OpenAI could not be reached. Try again.');
    }
    const headers = {};
    for (const [name, value] of upstream.headers) {
      if (!DROPPED.has(name) && !name.startsWith('access-control-')) headers[name] = value;
    }
    res.writeHead(upstream.status, headers);
    if (!upstream.body) return res.end();
    res.flushHeaders();
    // A broken stream ends the response abruptly, which the page reads as a failed call.
    await pipeline(Readable.fromWeb(upstream.body), res).catch(() => {});
  }

  async function api(req, res, url, origin) {
    if (req.headers['x-bpmn-studio'] !== '1') return sendError(res, 403, 'forbidden', 'Forbidden.');
    const route = `${req.method} ${url.pathname}`;
    if (route === 'GET /api/health') return sendJson(res, 200, { app: APP_ID });
    if (route === 'GET /api/chatgpt/status') return sendJson(res, 200, await oauth.status());
    if (route === 'POST /api/chatgpt/login') return sendJson(res, 200, { url: await oauth.login(`${origin}/auth/callback`) });
    if (route === 'POST /api/chatgpt/logout') return sendJson(res, 200, await oauth.logout());
    if (route === 'POST /api/chatgpt/v1/responses') return forward(req, res);
    return sendError(res, 404, 'not_found', 'Not found.');
  }

  async function handle(req, res) {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    const port = req.socket.localPort;
    const origin = `http://127.0.0.1:${port}`;
    const target = req.url ?? '/';
    if (!target.startsWith('/')) return send(res, 400, 'Bad request');
    // One origin only: browser storage (the diagrams) is per origin.
    if (req.headers.host === `localhost:${port}` && req.method === 'GET') return redirect(res, origin + target);
    if (req.headers.host !== `127.0.0.1:${port}`) return send(res, 403, 'Forbidden');

    // Split by hand: URL() would resolve '..' before the traversal check sees it.
    const pathname = target.split(/[?#]/, 1)[0];
    const url = new URL(origin + target);
    if (pathname === '/api' || pathname.startsWith('/api/')) return api(req, res, url, origin);
    if (req.method === 'GET' && pathname === '/auth/callback') {
      return redirect(res, `/?chatgpt=${await oauth.callback(url.searchParams)}`);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return serveStatic(req, res, distDir, pathname);
  }

  return createServer((req, res) => {
    handle(req, res).catch((error) => {
      if (res.headersSent) return res.destroy();
      if (error instanceof ApiError) return sendError(res, error.status, error.code, error.message);
      return sendError(res, 500, 'server_error', 'The local server failed.');
    });
  });
}

/** Listens on 127.0.0.1 only; rejects (e.g. EADDRINUSE) instead of picking another port. */
export function listen(server, port) {
  return new Promise((resolvePort, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolvePort(server.address().port);
    });
  });
}
