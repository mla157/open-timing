/**
 * Loads what the timekeeping view needs before it can work: the event (Sync_Threshold, maximum
 * records per number) and the start list (names, start numbers, scheduled start times, and the
 * transponder codes for the lookups of Req 16 and 17). Timekeepers may read both for the events
 * they were granted (Req 10.8); an event without a grant answers 403.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { isApiError, useApi, type EventView, type StartListEntry } from '../../api';

export type EventData =
  | { status: 'loading' }
  | { status: 'ready'; event: EventView; startList: readonly StartListEntry[] }
  /** The account has no grant for the event (403). */
  | { status: 'forbidden' }
  | { status: 'not-found' }
  | { status: 'error'; error: unknown };

export interface UseEventData {
  data: EventData;
  /** Loads everything again, showing the loading state. */
  retry(): void;
  /** Loads the start list again and returns it; rejects when the call fails. */
  reloadStartList(): Promise<readonly StartListEntry[]>;
}

export function useEventData(eventId: string): UseEventData {
  const api = useApi();
  const [data, setData] = useState<EventData>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setData({ status: 'loading' });
    void (async () => {
      try {
        const [event, startList] = await Promise.all([
          api.events.get(eventId, controller.signal),
          api.startList.get(eventId, controller.signal),
        ]);
        if (!controller.signal.aborted) setData({ status: 'ready', event, startList });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (isApiError(error) && error.status === 403) setData({ status: 'forbidden' });
        else if (isApiError(error) && error.status === 404) setData({ status: 'not-found' });
        else setData({ status: 'error', error });
      }
    })();
    return () => {
      controller.abort();
    };
  }, [api, eventId, attempt]);

  const retry = useCallback(() => {
    setAttempt((n) => n + 1);
  }, []);

  const latest = useRef(0);
  const reloadStartList = useCallback(async () => {
    const mine = ++latest.current;
    const startList = await api.startList.get(eventId);
    if (mine === latest.current) {
      setData((current) => (current.status === 'ready' ? { ...current, startList } : current));
    }
    return startList;
  }, [api, eventId]);

  return { data, retry, reloadStartList };
}
