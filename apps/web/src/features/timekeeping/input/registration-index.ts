/**
 * Start number and transponder lookup for the timekeeping input (Req 16.1, 16.2, 17.11).
 *
 * The view needs an answer within 200 ms after each keystroke (Req 16.1). The index is two
 * `Map`s built once per registration list, so a lookup is O(1) and nothing is scanned while the
 * timekeeper types. Rebuild the index when the registrations change, not on every keystroke.
 *
 * Pure and framework-free: no React, no DOM.
 */

/** The longest start number the input accepts. Keeps `Number(text)` exact. */
export const MAX_START_NUMBER_DIGITS = 9;

/** The part of a registration the input logic needs. Registrations of the API fit. */
export interface IndexableRegistration {
  id: string;
  startNumber?: number | undefined;
  transponderCode?: string | undefined;
}

export interface RegistrationIndex<R extends IndexableRegistration = IndexableRegistration> {
  readonly byStartNumber: ReadonlyMap<number, R>;
  readonly byTransponderCode: ReadonlyMap<string, R>;
}

/**
 * Builds the index. Registrations without a start number (or transponder code) are left out
 * of that map. If two registrations hold the same value (bad data, the backend rejects it for
 * transponder codes), the first one wins, so the answer is stable.
 */
export function buildRegistrationIndex<R extends IndexableRegistration>(
  registrations: Iterable<R>,
): RegistrationIndex<R> {
  const byStartNumber = new Map<number, R>();
  const byTransponderCode = new Map<string, R>();
  for (const registration of registrations) {
    const { startNumber, transponderCode } = registration;
    if (startNumber !== undefined && !byStartNumber.has(startNumber)) {
      byStartNumber.set(startNumber, registration);
    }
    if (
      transponderCode !== undefined &&
      transponderCode !== '' &&
      !byTransponderCode.has(transponderCode)
    ) {
      byTransponderCode.set(transponderCode, registration);
    }
  }
  return { byStartNumber, byTransponderCode };
}

export const EMPTY_REGISTRATION_INDEX: RegistrationIndex<never> = {
  byStartNumber: new Map<number, never>(),
  byTransponderCode: new Map<string, never>(),
};

/**
 * The start number a typed text stands for: ASCII digits only, 1 to
 * {@link MAX_START_NUMBER_DIGITS} characters, value of at least 1 (the API rejects 0).
 * Leading zeros are allowed ("007" is 7). Anything else gives `undefined`.
 */
export function parseStartNumber(text: string): number | undefined {
  if (text.length === 0 || text.length > MAX_START_NUMBER_DIGITS || !/^[0-9]+$/.test(text)) {
    return undefined;
  }
  const value = Number(text);
  return value >= 1 ? value : undefined;
}

export type StartNumberLookup<R extends IndexableRegistration = IndexableRegistration> =
  /** Nothing typed. */
  | { kind: 'empty' }
  /** The text is the start number of a registration of the event. */
  | { kind: 'found'; startNumber: number; registration: R }
  /**
   * No registration has this start number (Req 16.2). `startNumber` is missing when the text
   * is not a valid start number at all (for example "0").
   */
  | { kind: 'unknown'; text: string; startNumber?: number };

/** Looks up the registration for the typed start number text. O(1). */
export function lookupStartNumber<R extends IndexableRegistration>(
  index: RegistrationIndex<R>,
  text: string,
): StartNumberLookup<R> {
  if (text === '') return { kind: 'empty' };
  const startNumber = parseStartNumber(text);
  if (startNumber === undefined) return { kind: 'unknown', text };
  const registration = index.byStartNumber.get(startNumber);
  return registration === undefined
    ? { kind: 'unknown', text, startNumber }
    : { kind: 'found', startNumber, registration };
}

/** Looks up the registration that holds a transponder code (exact match, like the backend). */
export function lookupTransponderCode<R extends IndexableRegistration>(
  index: RegistrationIndex<R>,
  code: string,
): R | undefined {
  return index.byTransponderCode.get(code);
}
