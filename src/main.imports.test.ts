import { describe, expect, it } from 'vitest';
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
      ].sort(),
    );
    expect(dynamic).toEqual(['./mountShared']);
  });

  it('startApp.idb.tsx imports only react-dom/client, boot and dynamically mountApp', () => {
    const { static: found, dynamic } = specifiers(startIdbSource);
    expect(found).toEqual(['./lib/storage/boot', 'react-dom/client']);
    expect(dynamic).toEqual(['./mountApp']);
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
        './tabLocks',
      ].sort(),
    );
  });
});
