import { afterEach, describe, expect, it, vi } from 'vitest';
import errorBoundarySource from './components/ErrorBoundary.tsx?raw';
import bootSource from './lib/storage/boot.ts?raw';
import mainSource from './main.tsx?raw';
import startIdbSource from './startApp.idb.tsx?raw';

function specifiers(source: string): { static: string[]; dynamic: string[] } {
  const grab = (pattern: RegExp) => [...source.matchAll(pattern)].map((match) => match[1]).sort();
  return {
    static: grab(/(?:from|import)\s+'([^']+)'/g),
    dynamic: grab(/import\('([^']+)'\)/g),
  };
}

describe('entry imports', () => {
  it('main.tsx imports only the allowed modules', () => {
    const { static: found, dynamic } = specifiers(mainSource);
    expect(found).toEqual(
      [
        './lib/zodConfig',
        'react-dom/client',
        './index.css',
        './styles/assistant.css',
        './styles/bpmn-chrome.css',
        './styles/motion.css',
        './styles/notices.css',
        './startApp',
        './lib/route',
        // Imports nothing: it only asks the local server for the sign-in state, before storage is read.
        './lib/chatgpt/status',
      ].sort(),
    );
    expect(dynamic).toEqual(['./mountShared']);
  });

  it('startApp.idb.tsx imports only react-dom/client, boot and dynamically StorageBlocked and mountApp', () => {
    const { static: found, dynamic } = specifiers(startIdbSource);
    expect(found).toEqual(['./lib/storage/boot', 'react-dom/client']);
    expect(dynamic).toEqual(['./features/storage/StorageBlocked', './mountApp']);
  });

  it('lib/storage/boot.ts imports only the storage modules', () => {
    expect(specifiers(bootSource).static).toEqual(
      [
        '../diagnostics',
        '../storagePort',
        './broadcast',
        './cachedPort',
        './idbStore',
        './journal',
        './journalSweep',
        './storageEvents',
        './storageHealth',
        './tabCoordination',
        './tabLocks',
      ].sort(),
    );
  });

  it('lib/storage/boot.ts loads only migrate dynamically', () => {
    expect(specifiers(bootSource).dynamic).toEqual(['./migrate']);
  });

  it('S2: ErrorBoundary.tsx does not touch the app store', () => {
    expect(errorBoundarySource).not.toContain('useAppStore');
  });
});

describe('share route storage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('S1: importing mountShared writes nothing to localStorage', async () => {
    vi.resetModules();
    localStorage.clear();
    localStorage.setItem('bpmn-studio.richGraph.v1', '{"seed":true}');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem');
    await import('./mountShared');
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
  });
});
