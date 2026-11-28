/**
 * `RequireRole` sends a visitor without a session to `/login` and remembers the page they wanted
 * in the router state (`{ from: '/admin/events' }`). The login page navigates back with
 * `navigate(postLoginPath(location.state), { replace: true })`.
 */
export interface LoginRedirectState {
  from?: string;
}

/** Only paths of this app: no other site (`//host`, `https://…`) can be reached this way. */
export function isSafeInternalPath(path: string): boolean {
  return path.startsWith('/') && !path.startsWith('//') && !path.startsWith('/\\');
}

export function postLoginPath(state: unknown, fallback = '/'): string {
  const from = (state as LoginRedirectState | null | undefined)?.from;
  return typeof from === 'string' && isSafeInternalPath(from) ? from : fallback;
}
