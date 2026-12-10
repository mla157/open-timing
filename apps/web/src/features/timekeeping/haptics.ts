/**
 * Haptic feedback for the timekeeping view (roadmap 2.7): a short vibration confirms a recorded
 * time, a longer pattern warns about an unknown start number. Only phones and some tablets can
 * vibrate; everywhere else this does nothing. No React.
 */
export type HapticKind = 'confirm' | 'warning';

const PATTERNS: Record<HapticKind, number | number[]> = {
  confirm: 50,
  warning: [60, 80, 60],
};

/** Whether this device can vibrate (the Vibration API is mostly a phone feature). */
export function hapticsSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

/** Vibrates if the device can. Never throws: a missing vibration is not worth a failure. */
export function vibrate(kind: HapticKind): void {
  try {
    navigator.vibrate?.(PATTERNS[kind]);
  } catch {
    // Some browsers throw when the page has no user activation; the record still counts.
  }
}
