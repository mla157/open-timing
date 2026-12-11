/**
 * The live connection of the scoreboard (roadmap 2.6): a `results.updated` through the event
 * stream reloads the published results long before the next poll of `useResults`. The stream
 * needs a signed-in session with a grant for the event; without it the poll keeps the board
 * current, only slower.
 */
import { useEffect, useRef, useState } from 'react';
import { useApi } from '../../api';

export type ScoreboardStreamState = 'connecting' | 'open' | 'lost';

/** Bursts of record changes collapse into one reload this long after the last one. */
export const SCOREBOARD_RELOAD_DEBOUNCE_MS = 250;

export function useScoreboardStream(
  eventId: string,
  onResultsUpdated: () => void,
): ScoreboardStreamState {
  const api = useApi();
  const [state, setState] = useState<ScoreboardStreamState>('connecting');
  const latest = useRef(onResultsUpdated);
  useEffect(() => {
    latest.current = onResultsUpdated;
  });

  useEffect(() => {
    if (typeof EventSource === 'undefined') {
      setState('lost');
      return undefined;
    }
    setState('connecting');
    let timer: number | undefined;
    const schedule = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        latest.current();
      }, SCOREBOARD_RELOAD_DEBOUNCE_MS);
    };
    const opened = api.timeRecords.openStream(eventId, {
      'results.updated': schedule,
      onOpen: () => {
        setState('open');
        // Messages are not replayed: whatever changed while the stream was down comes now.
        schedule();
      },
      onError: () => {
        setState('lost');
      },
    });
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      opened.close();
    };
  }, [api, eventId]);

  return state;
}
