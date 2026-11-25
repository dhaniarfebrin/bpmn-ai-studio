import type { Root } from 'react-dom/client'
import { bootStorage } from './lib/storage/boot'

/** IndexedDB starter: the store reads storage while its module loads, so the app is imported only after the hydrate. */
export function startApp(root: Root): void {
  void bootStorage().then((boot) =>
    boot.adapter === 'blocked'
      ? import('./features/storage/StorageBlocked').then((m) => m.mountStorageBlocked(root, boot.reason))
      : import('./mountApp').then(({ mountApp }) => mountApp(root)),
  )
}
