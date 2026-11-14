import type { CloudConfig } from './config';

export interface CloudUser {
  uid: string;
  email: string | null;
}

/**
 * The sign-in the sync needs, kept small so Firebase can be swapped or faked. The token is handed out
 * on request and never stored or logged here.
 */
export interface AuthProvider {
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  /** A fresh ID token, or null when signed out. */
  getToken(): Promise<string | null>;
  /** Calls back with the current user (also once at start) and on every change. Returns the unsubscribe. */
  onChange(listener: (user: CloudUser | null) => void): () => void;
}

/** Firebase Google sign-in. The SDK is loaded on first use, so the no-cloud bundle never contains it. */
export function createFirebaseAuth(config: CloudConfig): AuthProvider {
  let loaded: Promise<{ auth: typeof import('firebase/auth'); instance: import('firebase/auth').Auth }> | null = null;
  const load = () => (loaded ??= (async () => {
    const [{ initializeApp }, auth] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
    const app = initializeApp(config.firebase);
    return { auth, instance: auth.getAuth(app) };
  })());
  return {
    async signIn() {
      const { auth, instance } = await load();
      await auth.signInWithPopup(instance, new auth.GoogleAuthProvider());
    },
    async signOut() {
      const { auth, instance } = await load();
      await auth.signOut(instance);
    },
    async getToken() {
      const { instance } = await load();
      return (await instance.currentUser?.getIdToken()) ?? null;
    },
    onChange(listener) {
      let off: (() => void) | null = null;
      let cancelled = false;
      void load().then(({ auth, instance }) => {
        if (cancelled) return;
        off = auth.onAuthStateChanged(instance, (user) => listener(user ? { uid: user.uid, email: user.email } : null));
      });
      return () => {
        cancelled = true;
        off?.();
      };
    },
  };
}
