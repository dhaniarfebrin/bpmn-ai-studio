export interface CloudConfig {
  apiUrl: string;
  firebase: { apiKey: string; authDomain: string; projectId: string };
}

/**
 * The cloud feature is on only when the API and the sign-in project are configured at build time.
 * Without VITE_API_URL nothing cloud-related renders, runs or loads.
 */
export function getCloudConfig(env: Record<string, string | undefined> = import.meta.env): CloudConfig | null {
  const apiUrl = env.VITE_API_URL?.trim().replace(/\/+$/, '');
  const apiKey = env.VITE_FIREBASE_API_KEY?.trim();
  const authDomain = env.VITE_FIREBASE_AUTH_DOMAIN?.trim();
  const projectId = env.VITE_FIREBASE_PROJECT_ID?.trim();
  if (!apiUrl || !apiKey || !authDomain || !projectId) return null;
  return { apiUrl, firebase: { apiKey, authDomain, projectId } };
}

/** The API base URL alone: viewing a share link needs no sign-in project. Null when VITE_API_URL is unset. */
export function getApiUrl(env: Record<string, string | undefined> = import.meta.env): string | null {
  return env.VITE_API_URL?.trim().replace(/\/+$/, '') || null;
}
