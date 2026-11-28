/** Event-level helpers shared by the event, registration and start list routes. */
import { assignAgeGroup } from '@open-timing/domain';
import type { Event } from '@open-timing/shared';
import type { Repositories } from '../db/repositories.js';

export type RegistrationClosedReason = 'closed' | 'deadline_passed' | 'limit_reached';

/** Whether the public form accepts registrations right now (Req 1.6, 2.3). */
export function registrationState(
  event: Pick<Event, 'registrationOpen' | 'registrationDeadline' | 'participantLimit'>,
  registrationCount: number,
  now: number,
): { open: true } | { open: false; reason: RegistrationClosedReason } {
  if (!event.registrationOpen) return { open: false, reason: 'closed' };
  if (now > event.registrationDeadline) return { open: false, reason: 'deadline_passed' };
  if (event.participantLimit !== undefined && registrationCount >= event.participantLimit) {
    return { open: false, reason: 'limit_reached' };
  }
  return { open: true };
}

export type EventView = Omit<Event, 'accessPasswordHash'> & {
  hasAccessPassword: boolean;
  registrationCount: number;
  /** Registrations without a matching age group: the organizer's notification (Req 1.5). */
  unassignedCount: number;
};

export async function toEventView(repos: Repositories, event: Event): Promise<EventView> {
  const { accessPasswordHash, ...rest } = event;
  return {
    ...rest,
    hasAccessPassword: accessPasswordHash !== undefined,
    registrationCount: await repos.registrations.countByEvent(event.id),
    unassignedCount: await repos.registrations.countByEvent(event.id, 'unassigned'),
  };
}

/**
 * Re-evaluates the age group of every registration of the event (Req 3.4). Anonymized
 * registrations keep their last assignment because their birth data may no longer be reliable.
 * Returns the number of registrations whose assignment changed.
 */
export async function reassignAgeGroups(repos: Repositories, event: Event): Promise<number> {
  const groups = await repos.ageGroups.listByEvent(event.id);
  let changed = 0;
  for (const registration of await repos.registrations.listByEvent(event.id)) {
    if (registration.anonymized) continue;
    const next = assignAgeGroup(registration, event, groups);
    if (
      next.ageGroupId === registration.ageGroupId &&
      next.assignmentStatus === registration.assignmentStatus
    ) {
      continue;
    }
    await repos.registrations.update(registration.id, {
      ageGroupId: next.ageGroupId ?? null,
      assignmentStatus: next.assignmentStatus,
    });
    changed++;
  }
  return changed;
}
