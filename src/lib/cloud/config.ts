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
