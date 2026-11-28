/** Default Sync_Threshold in milliseconds (Req 18.10). */
export const DEFAULT_SYNC_THRESHOLD_MS = 100;

/** Timestamps of one clock-offset round trip (all in ms since the Unix epoch). */
export interface ClockRoundTrip {
  /** Device time when the request was sent. */
  deviceSentMs: number;
  /** Server time when the request was received. */
  serverReceivedMs: number;
  /** Server time when the response was sent. */
  serverSentMs: number;
  /** Device time when the response was received. */
  deviceReceivedMs: number;
}

export interface ClockMeasurement {
  /** Server clock minus device clock, in ms (integer). */
  offsetMs: number;
  /** Maximum possible error: half the round-trip time, in ms (integer, rounded up). */
  uncertaintyMs: number;
}

/**
 * Computes Clock_Offset and Offset_Uncertainty from a round trip (Req 18.4).
 * offset = server - device; uncertainty = half the network round-trip time
 * (server processing time between receive and send is excluded).
 */
export function computeClockMeasurement(trip: ClockRoundTrip): ClockMeasurement {
  const { deviceSentMs: t0, serverReceivedMs: t1, serverSentMs: t2, deviceReceivedMs: t3 } = trip;
  const offsetMs = Math.round((t1 - t0 + (t2 - t3)) / 2);
  const roundTripMs = Math.max(0, t3 - t0 - (t2 - t1));
  const uncertaintyMs = Math.ceil(roundTripMs / 2);
  return { offsetMs, uncertaintyMs };
}

/** Effective time of a record: device tap time corrected by the applied offset (Req 5.1, 5.2, 6.6, 18.5). */
export function computeEffectiveTimeMs(deviceTapMs: number, appliedOffsetMs: number): number {
  return deviceTapMs + appliedOffsetMs;
}

export interface AppliedClockCorrection {
  appliedOffsetMs: number;
  /** Undefined when no measurement exists. */
  offsetUncertaintyMs: number | undefined;
  /** True when no measurement succeeded and offset 0 was applied (Req 18.14). */
  uncorrected: boolean;
}

/** Chooses the offset to apply for a new record from the latest measurement, if any (Req 18.5, 18.14). */
export function resolveClockCorrection(
  latest: ClockMeasurement | null | undefined,
): AppliedClockCorrection {
  if (!latest) {
    return { appliedOffsetMs: 0, offsetUncertaintyMs: undefined, uncorrected: true };
  }
  return {
    appliedOffsetMs: latest.offsetMs,
    offsetUncertaintyMs: latest.uncertaintyMs,
    uncorrected: false,
  };
}

export type SyncWarning =
  'not-synchronized' | 'offset-exceeds-threshold' | 'uncertainty-exceeds-threshold';

/**
 * Evaluates which clock-sync warnings apply (Req 18.7, 18.8, 18.9, 18.10).
 * Thresholds are inclusive: values equal to the threshold are accepted.
 * Returns an empty list when the clock is fine.
 */
export function evaluateSyncWarnings(
  latest: ClockMeasurement | null | undefined,
  syncThresholdMs: number = DEFAULT_SYNC_THRESHOLD_MS,
): SyncWarning[] {
  if (!latest) return ['not-synchronized'];
  const warnings: SyncWarning[] = [];
  if (Math.abs(latest.offsetMs) > syncThresholdMs) warnings.push('offset-exceeds-threshold');
  if (latest.uncertaintyMs > syncThresholdMs) warnings.push('uncertainty-exceeds-threshold');
  return warnings;
}
