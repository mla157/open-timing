/**
 * A whole number typed into a field: digits only (no sign, no decimals), at most 15 digits.
 * Undefined when the text is not such a number.
 */
export function parseWholeNumber(text: string): number | undefined {
  const trimmed = text.trim();
  return /^\d{1,15}$/.test(trimmed) ? Number(trimmed) : undefined;
}

/** A decimal number with a point or comma, for example the start interval `0.5` seconds. */
export function parseDecimal(text: string): number | undefined {
  const trimmed = text.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,3})?$/.test(trimmed)) return undefined;
  return Number(trimmed);
}

/** Milliseconds as seconds for a field (`30000` gives `30`, `500` gives `0.5`). */
export function msToSecondsText(ms: number): string {
  return String(ms / 1000);
}
