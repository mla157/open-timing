import { useCallback, useEffect, useState } from 'react';
import { isApiError, useApi, type PublicStartList } from '../../api';

export type StartListView =
  /** The first answer has not arrived. */
  | { kind: 'loading' }
  /** The server wants the access password first (Req 8.1). */
  | { kind: 'password' }
  | { kind: 'error'; error: unknown }
  | { kind: 'ready'; data: PublicStartList };

/**
 * How often the start list is asked for again while it is shown. Start times can still move on
 * the race day, so the page refreshes itself quietly; a hidden tab refreshes when it is shown.
 */
export const START_LIST_REFRESH_MS = 30_000;

/** Loads the public start list of an event, with the password prompt of a protected event. */
export function useStartList(eventId: string) {
  const api = useApi();
  const [view, setView] = useState<StartListView>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(true);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setRefreshing(true);
    api.public.startList(eventId, signal).then(
      (data) => {
        if (signal.aborted) return;
        setView({ kind: 'ready', data });
        setRefreshing(false);
      },
      (error: unknown) => {
        if (signal.aborted) return;
        setView(
          isApiError(error) && error.code === 'access_password_required'
            ? { kind: 'password' }
            : { kind: 'error', error },
        );
        setRefreshing(false);
      },
    );
    return () => {
      controller.abort();
    };
  }, [api, eventId, reloads]);

  const reload = useCallback(() => {
    setReloads((count) => count + 1);
  }, []);

  const ready = view.kind === 'ready';
  useEffect(() => {
    if (!ready) return undefined;
    const tick = () => {
      if (document.visibilityState === 'visible') reload();
    };
    const timer = window.setInterval(tick, START_LIST_REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [ready, reload]);

  return { view, refreshing, reload };
}
