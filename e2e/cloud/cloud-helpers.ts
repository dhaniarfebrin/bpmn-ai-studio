import path from 'node:path';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const API = `http://127.0.0.1:${process.env.MOCK_CLOUD_PORT || 8788}`;
export const FIXTURE_A = path.resolve('e2e/fixtures/coverage-valid.bpmn');
export const FIXTURE_B = path.resolve('e2e/fixtures/transaction.bpmn');
export const FIXTURE_C = path.resolve('e2e/fixtures/nested-boundary.bpmn');

/** A fresh account per test: the mock API keeps one account per uid, so specs never see each other's data. */
export const newUid = () => `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const authHeader = (uid: string) => ({ Authorization: `Bearer e2e:${uid}` });

/** The diagrams of an account on the mock API, with their documents. */
export async function serverDiagrams(request: APIRequestContext, uid: string) {
  const list = (await (await request.get(`${API}/v1/diagrams`, { headers: authHeader(uid) })).json()) as {
    diagrams: { client_id: string; name: string; rev: number }[];
  };
  return list.diagrams;
}

/**
 * Opens the app as one device: the fake sign-in is installed before the page's scripts run (the build in
 * `e2e-cloud` mode reads `window.__e2eCloudAuth`). The signed-in user lives in sessionStorage, so a reload
 * keeps the session and a fresh context starts signed out. No diagram is cleared on navigation.
 * With `signedIn` the session exists before the first load (once: a later sign-out stays signed out) and the
 * page opens on `path` (default: the workspace of the `default` diagram). Without it the page opens on `/`.
 */
export async function openDevice(page: Page, uid: string, opts: { fresh?: boolean; signedIn?: boolean; path?: string } = {}) {
  await page.addInitScript(({ id, fresh, signedIn }) => {
    const KEY = 'e2e-cloud-user';
    if (signedIn && !sessionStorage.getItem('e2e-cloud-init')) {
      sessionStorage.setItem('e2e-cloud-init', '1');
      sessionStorage.setItem(KEY, id);
    }
    const listeners = new Set<(user: { uid: string; email: string } | null) => void>();
    const current = () => {
      const stored = sessionStorage.getItem(KEY);
      return stored ? { uid: stored, email: `${stored}@example.com` } : null;
    };
    const emit = () => listeners.forEach((listener) => listener(current()));
    (window as unknown as Record<string, unknown>).__e2eCloudAuth = {
      async signIn() {
        sessionStorage.setItem(KEY, id);
        emit();
      },
      async signOut() {
        sessionStorage.removeItem(KEY);
        emit();
      },
      async getToken() {
        const user = current();
        return user ? `e2e:${user.uid}` : null;
      },
      onChange(listener: (user: { uid: string; email: string } | null) => void) {
        listeners.add(listener);
        listener(current());
        return () => listeners.delete(listener);
      },
    };
    if (!localStorage.getItem('bpmn-ai-storage')) {
      localStorage.setItem(
        'bpmn-ai-storage',
        JSON.stringify({
          state: {
            provider: 'router',
            apiKey: fresh ? '' : 'test-key',
            isConfigured: !fresh,
            hasAcknowledgedPrivacy: true,
            propertiesPanelCollapsed: true,
            availableModels: [],
            routerBaseUrl: 'http://127.0.0.1:1/v1',
            routerModels: [{ id: 'mock', label: 'Mock' }],
          },
          version: 0,
        }),
      );
    }
    localStorage.setItem('bpmn-studio.debug.motion', 'off');
  }, { id: uid, fresh: !!opts.fresh, signedIn: !!opts.signedIn });
  await page.goto(opts.path ?? (opts.signedIn ? '/d/default' : '/'));
  if (opts.signedIn && !opts.fresh && (opts.path ?? '/d/default').startsWith('/d/')) {
    await expect(page.locator('textarea[placeholder^="Describe"]')).toBeVisible();
  }
}

export async function importFile(page: Page, file: string) {
  await page.setInputFiles('input[type=file]', file);
  await expect(page.locator('.djs-element').first()).toBeVisible();
}

/** Ids of the nodes in the rich graph of every stored diagram of this device (a content fingerprint). */
export async function storedGraphs(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith('bpmn-studio.richGraph.v2'))
      .map((k) => localStorage.getItem(k) ?? ''),
  );
}

export async function localDiagrams(page: Page): Promise<{ id: string; name: string }[]> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('bpmn-studio.workspace.v1') || '{"diagrams":[]}').diagrams);
}
