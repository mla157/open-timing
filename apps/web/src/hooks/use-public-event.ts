import { useCallback, useEffect, useState } from 'react';
import { isApiError, useApi, type PublicEvent } from '../api';
import { cacheEvent, cachedEvent } from '../features/registration/offline';

export type EventLoad =
  | { status: 'loading' }
  /** `fromCache`: the server was unreachable and the last loaded copy is shown. */
  | { status: 'ready'; event: PublicEvent; fromCache?: boolean }
  | { status: 'not-found' }
  | { status: 'failed'; error: unknown };

const LOADING: EventLoad = { status: 'loading' };
const NOT_FOUND: EventLoad = { status: 'not-found' };

/**
 * Loads the public data of an event: name, date, location, privacy notice, and whether
 * registration is open (Req 1.1, 1.6). Used by the registration form and the public event page.
 * `reload` tries again after a failure.
 *
 * Every successful answer is cached on the device, so a registration desk without connectivity
 * can still open the page (roadmap 6.4). A network failure falls back to that copy; a 404 never
 * does, because the event may really be gone.
 */
export function usePublicEvent(eventId: string) {
  const api = useApi();
  const [load, setLoad] = useState<EventLoad>(LOADING);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoad(LOADING);
    api.public.event(eventId, controller.signal).then(
      (event) => {
        if (controller.signal.aborted) return;
        cacheEvent(event);
        setLoad({ status: 'ready', event });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (isApiError(error) && error.status === 404) {
          setLoad(NOT_FOUND);
          return;
        }
        const cached = cachedEvent(eventId);
        if (cached !== undefined) setLoad({ status: 'ready', event: cached, fromCache: true });
        else setLoad({ status: 'failed', error });
      },
    );
    return () => {
      controller.abort();
    };
  }, [api, eventId, reloads]);

  const reload = useCallback(() => {
    setReloads((n) => n + 1);
  }, []);
  const markNotFound = useCallback(() => {
    setLoad(NOT_FOUND);
  }, []);

  return { load, reload, markNotFound };
}
