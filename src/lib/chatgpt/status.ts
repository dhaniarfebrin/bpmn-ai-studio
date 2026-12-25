// The local server's "Continue with ChatGPT" state (local/server.mjs). Must not import the store: the store reads this.

export interface ChatgptStatus {
  signedIn: boolean;
  planEnabled: boolean;
  email: string | null;
  models: Array<{ id: string; label: string }>;
}

const SIGNED_OUT: ChatgptStatus = { signedIn: false, planEnabled: false, email: null, models: [] };
let current = SIGNED_OUT;
// Counts loads and sign-outs, so a slow answer never overwrites a newer state.
let revision = 0;
let loading: Promise<unknown> = Promise.resolve();
// Set when the app itself starts a sign-in: a ?chatgpt= link from another site is ignored.
const LOGIN_MARKER = 'bpmn-ai-chatgpt-login';

export const CHATGPT_USAGE_URL = 'https://chatgpt.com/settings/usage';

export type ChatgptReturn = 'connected' | 'denied' | 'noplan' | 'error';
let returned: ChatgptReturn | null = null;

/** Reads the sign-in callback's ?chatgpt= result once and removes it from the address bar. */
export function takeChatgptReturn(): ChatgptReturn | null {
  const url = new URL(window.location.href);
  const value = url.searchParams.get('chatgpt');
  const known = value === 'connected' || value === 'denied' || value === 'noplan' || value === 'error';
  returned = known && sessionStorage.getItem(LOGIN_MARKER) !== null ? value : null;
  if (value !== null) {
    sessionStorage.removeItem(LOGIN_MARKER);
    url.searchParams.delete('chatgpt');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }
  return returned;
}

export function getChatgptReturn(): ChatgptReturn | null {
  return returned;
}

/** True only in the build made for the local server (`bun run build:local`). */
export function isLocalBuild(): boolean {
  return import.meta.env.VITE_LOCAL_SERVER === '1';
}

export function getChatgptStatus(): ChatgptStatus {
  return current;
}

async function api<T>(path: string, method = 'GET'): Promise<T> {
  const response = await fetch(`/api/chatgpt/${path}`, { method, headers: { 'x-bpmn-studio': '1' } });
  const body = (await response.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (!response.ok || !body) throw new Error(body?.error?.message ?? `HTTP ${response.status}`);
  return body;
}

/** A failed load counts as signed out, so the app always starts. */
export function loadChatgptStatus(): Promise<ChatgptStatus> {
  const mine = ++revision;
  const load = api<ChatgptStatus>('status')
    .catch(() => SIGNED_OUT)
    .then((status) => {
      if (mine === revision) current = status;
      return current;
    });
  loading = load;
  return load;
}

/** Resolves when the latest load has finished, which can be after the app has started. */
export function chatgptStatusLoaded(): Promise<unknown> {
  return loading;
}

/** Leaves the app for OpenAI's sign-in page; the callback comes back to /?chatgpt=... */
export async function startLogin(): Promise<void> {
  const { url } = await api<{ url: string }>('login', 'POST');
  sessionStorage.setItem(LOGIN_MARKER, '1');
  window.location.assign(url);
}

export async function logout(): Promise<{ revoked: boolean }> {
  const result = await api<{ revoked: boolean }>('logout', 'POST');
  revision++;
  current = SIGNED_OUT;
  return result;
}
