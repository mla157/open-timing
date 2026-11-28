import { createContext, useContext } from 'react';
import type { EventView } from '../../../api';

export interface EventContextValue {
  /** The event of the page, as the backend sees it (with counters). */
  event: EventView;
  /** Loads the event again, after a change that affects its counters. */
  refresh(): Promise<void>;
  /** Replaces the event with an answer of the server, without another request. */
  update(event: EventView): void;
}

export const EventContext = createContext<EventContextValue | undefined>(undefined);

/** The event of the current `/admin/events/:eventId/…` page. */
export function useEvent(): EventContextValue {
  const value = useContext(EventContext);
  if (value === undefined) throw new Error('useEvent needs an <EventLayout>');
  return value;
}
