import { sharedTokenFromPath } from './cloud/sharedPath';
import { afterFlush } from './storage/tabCoordination';

export type Route =
  | { kind: 'landing' }
  | { kind: 'home' }
  | { kind: 'diagram'; id: string }
  | { kind: 'shared'; token: string };

const DIAGRAM_PATH = /^\/d\/([A-Za-z0-9._-]{1,128})\/?$/;

/** Maps a URL path to a screen. Any path that is not Home, a diagram or a share link is the landing. */
export function parseRoute(pathname: string): Route {
  const token = sharedTokenFromPath(pathname);
  if (token) return { kind: 'shared', token };
  if (/^\/app\/?$/.test(pathname)) return { kind: 'home' };
  const id = DIAGRAM_PATH.exec(pathname)?.[1];
  return id ? { kind: 'diagram', id } : { kind: 'landing' };
}

/** The diagram id in a `/d/<id>` path, or null for any other path. */
export function diagramIdFromPath(pathname: string): string | null {
  const route = parseRoute(pathname);
  return route.kind === 'diagram' ? route.id : null;
}

export const HOME_PATH = '/app';
export const diagramPath = (id: string) => `/d/${id}`;

// Every move between screens is a full page load: a diagram switch must reload the page (see getPageDiagramId).
export function goHome(): void {
  afterFlush(() => window.location.assign(HOME_PATH));
}

export function openDiagram(id: string): void {
  afterFlush(() => window.location.assign(diagramPath(id)));
}
