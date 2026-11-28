import { useCallback, useEffect, useState } from 'react';
import { isApiError, useApi, type PublicEvent } from '../../api';

export type EventLoad =
  | { status: 'loading' }
  | { status: 'ready'; event: PublicEvent }
  | { status: 'not-found' }
  | { status: 'failed'; error: unknown };

const LOADING: EventLoad = { status: 'loading' };
const NOT_FOUND: EventLoad = { status: 'not-found' };

/**
 * Loads the public data of the event: name, date, location, privacy notice, and whether
 * registration is open (Req 1.1, 1.6). `reload` tries again after a failure.
 */
export function useRegistrationEvent(eventId: string) {
  const api = useApi();
  const [load, setLoad] = useState<EventLoad>(LOADING);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoad(LOADING);
    api.public.event(eventId, controller.signal).then(
      (event) => {
        if (!controller.signal.aborted) setLoad({ status: 'ready', event });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setLoad(
          isApiError(error) && error.status === 404 ? NOT_FOUND : { status: 'failed', error },
        );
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
