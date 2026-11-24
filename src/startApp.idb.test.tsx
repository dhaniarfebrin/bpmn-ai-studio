import { describe, expect, it, vi } from 'vitest';
import type { Root } from 'react-dom/client';
import { bootStorage } from './lib/storage/boot';
import { mountApp } from './mountApp';
import { startApp } from './startApp.idb';

vi.mock('./lib/storage/boot');
vi.mock('./mountApp');

describe('startApp.idb', () => {
  it('imports and mounts the app only after bootStorage resolved', async () => {
    let resolveBoot: (value: { adapter: 'localStorage'; reason: string }) => void = () => undefined;
    vi.mocked(bootStorage).mockReturnValue(
      new Promise((resolve) => {
        resolveBoot = resolve;
      }),
    );
    const root = {} as Root;
    startApp(root);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(mountApp).not.toHaveBeenCalled();
    resolveBoot({ adapter: 'localStorage', reason: 'test' });
    await vi.waitFor(() => expect(mountApp).toHaveBeenCalledWith(root));
  });
});
