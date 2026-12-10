/**
 * Which scheduled participant an unassigned start record probably belongs to (roadmap 2.1):
 * the start schedule and the record time narrow it down, the timekeeper confirms with one tap.
 * Pure, no React.
 */
import type { Participant } from './display-records';

/**
 * How far the record time may be from the scheduled start for a suggestion: enough for a late
 * start or a stopped clock, small enough that a drifted schedule does not suggest the wrong
 * person.
 */
export const SUGGESTION_WINDOW_MS = 10 * 60_000;

export interface StartSuggestion {
  participant: Participant;
  /** The scheduled start time of the participant, in epoch ms. */
  startTime: number;
  /** Record time minus scheduled start time; negative when the start was early. */
  deltaMs: number;
}

export interface SuggestableRecord {
  type: 'start' | 'finish';
  effectiveTimeMs: number;
}

/**
 * The scheduled participant an unassigned start record belongs to: the one whose scheduled
 * start is closest to the record time, within `windowMs`. Participants that already have a
 * start record are left out. Finish records get no suggestion: the finish order is not the
 * start schedule.
 */
export function suggestStartAssignee(
  record: SuggestableRecord,
  schedule: readonly Participant[],
  startedNumbers: ReadonlySet<number>,
  windowMs: number = SUGGESTION_WINDOW_MS,
): StartSuggestion | undefined {
  if (record.type !== 'start') return undefined;
  let best: StartSuggestion | undefined;
  for (const participant of schedule) {
    const { startNumber, startTime } = participant;
    if (startNumber === undefined || startTime === undefined || startedNumbers.has(startNumber)) {
      continue;
    }
    const deltaMs = record.effectiveTimeMs - startTime;
    if (Math.abs(deltaMs) > windowMs) continue;
    if (
      best === undefined ||
      Math.abs(deltaMs) < Math.abs(best.deltaMs) ||
      (Math.abs(deltaMs) === Math.abs(best.deltaMs) &&
        (startTime < best.startTime ||
          (startTime === best.startTime && startNumber < (best.participant.startNumber ?? 0))))
    ) {
      best = { participant, startTime, deltaMs };
    }
  }
  return best;
}
