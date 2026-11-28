import { isAuthorized, type Action } from '@open-timing/domain';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useApi } from '../api/ApiProvider';
import { isApiError } from '../api/errors';
import type { PublicUser, Role, Session } from '../api/types';
import { clearSessionCache, readSessionCache, writeSessionCache } from './session-cache';

/** The start checks give up after this long and fall back to the copy kept on the device. */
const BOOTSTRAP_TIMEOUT_MS = 8000;

export interface AuthState {
  /** `loading` until the first answer (or failure) of the server. */
  status: 'loading' | 'ready';
  /** No user exists yet: the app sends the visitor to `/setup` (Req 10.10). */
  setupRequired: boolean;
  user: PublicUser | null;
  /** Events a timekeeper may record for. */
  eventGrants: readonly string[];
  /** The server could not be reached; `user` is the one last seen on this device. */
  offline: boolean;
}

export interface AuthContextValue extends AuthState {
  /** Rejects with an `ApiError` (`invalid_credentials`, `too_many_attempts`, …). */
  login(email: string, password: string): Promise<PublicUser>;
  logout(): Promise<void>;
  /** Asks the server again who is signed in, for example after the first administrator is created. */
  refresh(): Promise<void>;
  hasRole(role: Role): boolean;
  hasAnyRole(roles: readonly Role[]): boolean;
  /** Whether the role matrix lets the user do `action` (on `eventId` for event-scoped actions). */
  can(action: Action, eventId?: string): boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const LOADING: AuthState = {
  status: 'loading',
  setupRequired: false,
  user: null,
  eventGrants: [],
  offline: false,
};

const signedIn = (session: Session, offline = false): AuthState => ({
  status: 'ready',
  setupRequired: false,
  user: session.user,
  eventGrants: session.eventGrants,
  offline,
});

const signedOut: AuthState = { ...LOADING, status: 'ready' };

/**
 * Knows who is signed in. At start it asks `GET /api/setup/status` (no administrator yet?) and
 * `GET /api/auth/me`. Without a network it falls back to the session last seen on the device.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const [state, setState] = useState<AuthState>(LOADING);

  const refresh = useCallback(async () => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      controller.abort();
    }, BOOTSTRAP_TIMEOUT_MS);
    try {
      // Both questions are asked at once; an anonymous visitor gets 401 for `me`, which is normal.
      const [setup, me] = await Promise.allSettled([
        api.setup.status(controller.signal),
        api.auth.me(controller.signal),
      ]);
      // A failed status check is "unknown": treated as "no setup needed". If the server is down,
      // `me` failed too and the session kept on the device is used.
      if (setup.status === 'fulfilled' && setup.value.setupRequired) {
        clearSessionCache();
        setState({ ...signedOut, setupRequired: true });
      } else if (me.status === 'fulfilled') {
        writeSessionCache(me.value);
        setState(signedIn(me.value));
      } else if (isApiError(me.reason) && me.reason.status === 401) {
        clearSessionCache();
        setState(signedOut);
      } else {
        const cached = readSessionCache();
        setState(cached === undefined ? { ...signedOut, offline: true } : signedIn(cached, true));
      }
    } finally {
      window.clearTimeout(timer);
    }
  }, [api]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // The server ended the session (timeout, deactivated user): show the app as signed out.
  useEffect(
    () =>
      api.client.onSessionExpired(() => {
        clearSessionCache();
        setState((current) => ({ ...current, user: null, eventGrants: [], offline: false }));
      }),
    [api],
  );

  const login = useCallback(
    async (email: string, password: string) => {
      await api.auth.login({ email, password });
      const session = await api.auth.me();
      writeSessionCache(session);
      setState(signedIn(session));
      return session.user;
    },
    [api],
  );

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
    } catch {
      // Offline or the session is already gone. The app signs out locally either way.
    }
    clearSessionCache();
    setState((current) => ({ ...current, user: null, eventGrants: [], offline: false }));
  }, [api]);

  const value = useMemo<AuthContextValue>(() => {
    const roles = state.user?.roles ?? [];
    const hasRole = (role: Role) => roles.includes(role);
    return {
      ...state,
      login,
      logout,
      refresh,
      hasRole,
      hasAnyRole: (wanted) => wanted.some(hasRole),
      can: (action, eventId) =>
        state.user !== null &&
        isAuthorized(
          { userId: state.user.id, roles, eventGrants: state.eventGrants },
          action,
          eventId,
        ),
    };
  }, [state, login, logout, refresh]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (value === undefined) throw new Error('useAuth needs an <AuthProvider>');
  return value;
}
