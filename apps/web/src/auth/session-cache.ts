import type { PublicUser, Session } from '../api/types';

const KEY = 'open-timing.session';

function isSession(value: unknown): value is Session {
  if (typeof value !== 'object' || value === null) return false;
  const { user, eventGrants } = value as Partial<Record<keyof Session, unknown>>;
  if (typeof user !== 'object' || user === null) return false;
  const { id, roles } = user as Partial<Record<keyof PublicUser, unknown>>;
  return (
    typeof id === 'string' &&
    Array.isArray(roles) &&
    Array.isArray(eventGrants) &&
    (eventGrants as unknown[]).every((g) => typeof g === 'string')
  );
}

/**
 * The last session answer is kept on the device, so that the app can start without a network:
 * the timekeeping view has to open at a venue without reception (Req 6.4). It only drives what
 * the UI shows. The server still checks the session cookie on every call. It is removed on
 * logout and when the server ends the session.
 */
export function readSessionCache(
  storage: Storage | undefined = safeStorage(),
): Session | undefined {
  try {
    const raw = storage?.getItem(KEY);
    if (raw === null || raw === undefined) return undefined;
    const parsed: unknown = JSON.parse(raw);
    return isSession(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function writeSessionCache(
  session: Session,
  storage: Storage | undefined = safeStorage(),
): void {
  try {
    storage?.setItem(KEY, JSON.stringify(session));
  } catch {
    // Private mode or full storage: the app then needs a connection to start.
  }
}

export function clearSessionCache(storage: Storage | undefined = safeStorage()): void {
  try {
    storage?.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}

function safeStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}
