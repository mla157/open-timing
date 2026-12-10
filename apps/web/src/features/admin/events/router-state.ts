/**
 * Messages that one admin page hands to the next through the router state, for example "event
 * created" on the page that follows the creation form. The state survives a reload of the page
 * in the browser history, so every reader checks the shape instead of trusting it.
 */

/** State for the event page (`/admin/events/:eventId/…`). */
export type EventPageState =
  | { notice: 'created' }
  | { notice: 'cloned' }
  | {
      notice: 'imported';
      counts: { ageGroups: number; registrations: number; timeRecords: number };
      /** The server unpublished the results of the imported event. */
      unpublished: boolean;
    };

/** State for the list of events (`/admin`). */
export type EventsPageState = { notice: 'deleted'; name: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function readEventPageState(state: unknown): EventPageState | undefined {
  if (!isRecord(state)) return undefined;
  if (state['notice'] === 'created') return { notice: 'created' };
  if (state['notice'] === 'cloned') return { notice: 'cloned' };
  const counts = state['counts'];
  if (state['notice'] === 'imported' && isRecord(counts)) {
    const number = (key: string): number =>
      typeof counts[key] === 'number' ? (counts[key] as number) : 0;
    return {
      notice: 'imported',
      counts: {
        ageGroups: number('ageGroups'),
        registrations: number('registrations'),
        timeRecords: number('timeRecords'),
      },
      unpublished: state['unpublished'] === true,
    };
  }
  return undefined;
}

export function readEventsPageState(state: unknown): EventsPageState | undefined {
  if (isRecord(state) && state['notice'] === 'deleted' && typeof state['name'] === 'string') {
    return { notice: 'deleted', name: state['name'] };
  }
  return undefined;
}
