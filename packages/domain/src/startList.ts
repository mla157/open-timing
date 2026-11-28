import type { Ms, Registration } from '@open-timing/shared';

export type StartListOrder = 'random' | 'registration_time' | 'manual';

export interface StartListOptions {
  order: StartListOrder;
  /** Interval between consecutive start times, ms (Req 2.6). */
  startInterval: Ms;
  /** Start time of the first participant when no start time is assigned yet. */
  firstStartTime: Ms;
  /** First start number when none is assigned yet. Default 1. */
  firstStartNumber?: number;
  /** Returns a number in [0, 1). Injectable for determinism. Default `Math.random`. */
  rng?: () => number;
  /** Registration ids in the desired order; used by `manual`. Unlisted ones follow in input order. */
  manualOrder?: readonly string[];
}

type StartListEntry = Pick<Registration, 'id' | 'startNumber' | 'startTime'>;

function isAssigned(entry: StartListEntry): boolean {
  return entry.startNumber !== undefined && entry.startTime !== undefined;
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(rng() * (i + 1)));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

function orderEntries<T extends StartListEntry>(
  entries: readonly T[],
  options: StartListOptions,
): T[] {
  switch (options.order) {
    case 'random':
      return shuffle(entries, options.rng ?? Math.random);
    case 'registration_time':
      // Input order is the registration order.
      return [...entries];
    case 'manual': {
      const rank = new Map<string, number>();
      (options.manualOrder ?? []).forEach((id, index) => {
        if (!rank.has(id)) rank.set(id, index);
      });
      const listed = entries
        .filter((entry) => rank.has(entry.id))
        .sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
      const unlisted = entries.filter((entry) => !rank.has(entry.id));
      return [...listed, ...unlisted];
    }
  }
}

/**
 * Generates or regenerates a start list (Req 2.6, 4.4, 4.8, 4.9).
 *
 * Registrations that already have both a start number and a start time are returned unchanged.
 * The others receive the next unused start numbers (above the highest existing one) and start
 * times spaced by the interval, beginning one interval after the latest existing start time
 * (or at `firstStartTime` when nothing is assigned). Returns new objects in input order.
 */
export function generateStartList<T extends StartListEntry>(
  registrations: readonly T[],
  options: StartListOptions,
): T[] {
  const assigned = registrations.filter(isAssigned);
  const pending = registrations.filter((entry) => !isAssigned(entry));

  const maxNumber = assigned.reduce(
    (max, entry) => Math.max(max, entry.startNumber!),
    (options.firstStartNumber ?? 1) - 1,
  );
  const nextTime =
    assigned.length > 0
      ? assigned.reduce((max, entry) => Math.max(max, entry.startTime!), -Infinity) +
        options.startInterval
      : options.firstStartTime;

  const updates = new Map<string, { startNumber: number; startTime: Ms }>();
  orderEntries(pending, options).forEach((entry, index) => {
    updates.set(entry.id, {
      startNumber: maxNumber + 1 + index,
      startTime: nextTime + index * options.startInterval,
    });
  });

  return registrations.map((entry) => {
    const update = updates.get(entry.id);
    return update ? { ...entry, ...update } : entry;
  });
}
