/** The path `/s/<token>`; null for any other path. Tokens are 22 base64url characters. */
export function sharedTokenFromPath(pathname: string): string | null {
  return /^\/s\/([A-Za-z0-9_-]{22})\/?$/.exec(pathname)?.[1] ?? null;
}
