/**
 * Results recalculation (Req 7.1, 19.7). Results are derived from the stored time records,
 * participation statuses, age groups and the event resolution, and cached in the `results`
 * table. Call {@link recalculateResults} inside the transaction that changed one of those inputs.
 */
import { calculateResults, type ResultRecord } from '@open-timing/domain';
import type { Event, Result } from '@open-timing/shared';
import { createRepositories, type Repositories, type Store } from '../db/repositories.js';
import { lockEvent } from './registration-service.js';

/**
 * Recomputes and persists the results of an event from the full-resolution effective times.
 * `serverReceivedAt` is never read (Req 5.11).
 *
 * Where the event uses scheduled start times (a start interval is configured), a registration
 * with a scheduled start time and no start record starts at that time (Req 5.4). A start record
 * of a timekeeper overrides it.
 */
export async function recalculateResults(repos: Repositories, event: Event): Promise<Result[]> {
  const registrations = await repos.registrations.listByEvent(event.id);
  const rows = await repos.timeRecords.listByEvent(event.id);
  const records: ResultRecord[] = rows.map((r) => ({
    ...(r.registrationId !== undefined ? { registrationId: r.registrationId } : {}),
    type: r.type,
    effectiveTimeMs: r.effectiveTimeMs,
    deleted: r.deleted,
  }));
  if (event.startInterval !== undefined) {
    const started = new Set(
      rows.filter((r) => r.type === 'start' && !r.deleted).map((r) => r.registrationId),
    );
    for (const reg of registrations) {
      if (reg.startTime !== undefined && !started.has(reg.id)) {
        records.push({
          registrationId: reg.id,
          type: 'start',
          effectiveTimeMs: reg.startTime,
          deleted: false,
        });
      }
    }
  }
  const results = calculateResults(registrations, records, event.timeResolution);
  await repos.results.replaceForEvent(
    event.id,
    results.map((r) => ({ ...r, eventId: event.id })),
  );
  return results;
}

/**
 * Like {@link recalculateResults}, but reads the current event inside the caller's transaction so
 * that a resolution changed by a concurrent request is not overwritten with stale settings.
 */
export async function recalculateEventResults(
  repos: Repositories,
  eventId: string,
): Promise<Result[]> {
  const event = await repos.events.findById(eventId);
  return event === undefined ? [] : recalculateResults(repos, event);
}

/**
 * Runs `fn` in a transaction holding the event lock, so concurrent batches, corrections and
 * recalculations of one event are serialized (on PostgreSQL via `SELECT ... FOR UPDATE`; SQLite
 * runs one transaction at a time).
 */
export function eventTransaction<T>(
  store: Store,
  eventId: string,
  fn: (repos: Repositories) => Promise<T>,
): Promise<T> {
  return store.db.transaction(async (tx) => {
    await lockEvent(tx, eventId);
    return fn(createRepositories(tx));
  });
}
