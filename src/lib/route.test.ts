import { describe, expect, it } from 'vitest';
import { diagramIdFromPath, parseRoute } from './route';

const TOKEN = 'AAAAAAAAAAAAAAAAAAAAAA';

describe('parseRoute', () => {
  it('maps each screen', () => {
    expect(parseRoute('/')).toEqual({ kind: 'landing' });
    expect(parseRoute('/app')).toEqual({ kind: 'home' });
    expect(parseRoute('/app/')).toEqual({ kind: 'home' });
    expect(parseRoute('/d/default')).toEqual({ kind: 'diagram', id: 'default' });
    expect(parseRoute('/d/dabc123.x-y_z/')).toEqual({ kind: 'diagram', id: 'dabc123.x-y_z' });
    expect(parseRoute(`/s/${TOKEN}`)).toEqual({ kind: 'shared', token: TOKEN });
  });

  it('treats anything else, including bad ids, as the landing', () => {
    for (const p of ['/d/', '/d', '/d/a/b', '/d/a b', '/d/%2e', `/d/${'a'.repeat(129)}`, '/apps', '/x/app', '/s/short'])
      expect(parseRoute(p)).toEqual({ kind: 'landing' });
  });
});

describe('diagramIdFromPath', () => {
  it('returns the id only for a diagram path', () => {
    expect(diagramIdFromPath('/d/abc')).toBe('abc');
    expect(diagramIdFromPath('/app')).toBeNull();
    expect(diagramIdFromPath('/')).toBeNull();
  });
});
