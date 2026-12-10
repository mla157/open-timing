import { useCallback, useEffect, useState } from 'react';
import { isApiError, useApi, type PublicResults } from '../../api';

export type PublishedResults = Extract<PublicResults, { state: 'published' }>;

export type ResultsView =
  /** The first answer has not arrived. */
  | { kind: 'loading' }
  /** The organizer has not published the results, with or without a password (Req 8.7). */
  | { kind: 'not_published' }
  /** The server wants the access password first (Req 8.1). */
  | { kind: 'password' }
  | { kind: 'error'; error: unknown }
  | {
      kind: 'published';
      data: PublishedResults;
      /** The age group `data` is limited to; none for the whole list. */
      ageGroupId: string | undefined;
    };

export interface ResultsLoader {
  /** The last answer. It stays in place while a new one is loading, so the page does not jump. */
  view: ResultsView;
  /** A request is under way. */
  refreshing: boolean;
  /** Asks the server again, for example after the password was accepted. */
  reload(): void;
  /** The server turned down a request for lack of access (the cookie ended): ask for the password. */
  requirePassword(): void;
}

const requestOptions = (ageGroupId: string | undefined, locale: string) => ({
  locale,
  ...(ageGroupId === undefined ? {} : { ageGroupId }),
});

/**
 * How often the public results are asked for again while they are shown. The page is a snapshot
 * of the server; timekeepers keep recording during the event, so it refreshes itself quietly
 * (the table stays in place while the new answer loads).
 */
export const RESULTS_REFRESH_MS = 20_000;

/**
 * Loads the public results of an event, of one age group when `ageGroupId` is set, with the
 * times formatted for `locale` by the server (Req 13.5, 19.8). A new request starts when any of
 * them changes, and the one before it is cancelled.
 */
export function useResults(
  eventId: string,
  ageGroupId: string | undefined,
  locale: string,
): ResultsLoader {
  const api = useApi();
  const [view, setView] = useState<ResultsView>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(true);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setRefreshing(true);

    const load = async (): Promise<{ answer: PublicResults; appliedAgeGroupId?: string }> => {
      try {
        const answer = await api.public.results(
          eventId,
          requestOptions(ageGroupId, locale),
          signal,
        );
        return { answer, ...(ageGroupId === undefined ? {} : { appliedAgeGroupId: ageGroupId }) };
      } catch (error) {
        // An age group of an old link that no longer exists: show everybody instead of an error.
        if (ageGroupId !== undefined && isApiError(error) && error.status === 404) {
          return {
            answer: await api.public.results(eventId, requestOptions(undefined, locale), signal),
          };
        }
        throw error;
      }
    };

    void load().then(
      ({ answer, appliedAgeGroupId }) => {
        if (signal.aborted) return;
        setView(
          answer.state === 'published'
            ? { kind: 'published', data: answer, ageGroupId: appliedAgeGroupId }
            : { kind: 'not_published' },
        );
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
  }, [api, eventId, ageGroupId, locale, reloads]);

  const reload = useCallback(() => {
    setReloads((count) => count + 1);
  }, []);

  // Live results: while the published list is shown, refresh it in the background. A hidden
  // tab waits and refreshes as soon as it is shown again.
  const published = view.kind === 'published';
  useEffect(() => {
    if (!published) return undefined;
    const tick = () => {
      if (document.visibilityState === 'visible') reload();
    };
    const timer = window.setInterval(tick, RESULTS_REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [published, reload]);
  const requirePassword = useCallback(() => {
    setView({ kind: 'password' });
  }, []);

  return { view, refreshing, reload, requirePassword };
}
