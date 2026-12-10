/** Copying an event's settings into a saved template (roadmap 4.6). */
import type { Event, EventTemplateSettings } from '@open-timing/shared';

/**
 * The settings a template carries. Identity (id, owner), state (open, published), the access
 * password and certificate images stay with the event: a new event starts closed and clean.
 */
export function settingsFromEvent(event: Event): EventTemplateSettings {
  return {
    type: event.type,
    ageBasis: event.ageBasis,
    timeResolution: event.timeResolution,
    ...(event.startInterval !== undefined ? { startInterval: event.startInterval } : {}),
    ...(event.maxRecordsPerNumber !== undefined
      ? { maxRecordsPerNumber: event.maxRecordsPerNumber }
      : {}),
    syncThresholdMs: event.syncThresholdMs,
    ...(event.transponderIntervalMs !== undefined
      ? { transponderIntervalMs: event.transponderIntervalMs }
      : {}),
    ...(event.transponderCodeLength !== undefined
      ? { transponderCodeLength: event.transponderCodeLength }
      : {}),
    ...(event.participantLimit !== undefined ? { participantLimit: event.participantLimit } : {}),
    certificatesEnabled: event.certificatesEnabled,
    ...(event.abbreviateNames !== undefined ? { abbreviateNames: event.abbreviateNames } : {}),
    emailConfirmationEnabled: event.emailConfirmationEnabled,
    privacyNotice: event.privacyNotice,
  };
}
