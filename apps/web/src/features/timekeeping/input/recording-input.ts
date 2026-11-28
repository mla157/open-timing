/**
 * Recording input logic of the timekeeping view (Req 17.1 to 17.7, 17.11; checks of Req 16).
 *
 * `handleKey(state, input, settings)` is a pure reducer. It gets the input state, one key press
 * and the current settings, and returns the next state and a list of effects for the view to
 * run in order:
 *
 * - `preventDefault`: call `event.preventDefault()`. Always first. It keeps F5 from reloading
 *   the page, Enter from submitting a form, and a handled digit from being typed twice.
 * - `record`: store a Time_Record. The view reads the device clock when the key goes down (before
 *   calling `handleKey`) and adds the timestamp, the clock offset and the record identifier.
 * - `clearInput`: the input text is now empty. The returned state already says so; the effect
 *   is for views that keep the text in an uncontrolled `<input>`.
 * - `warn`: something the timekeeper should see or hear (Req 16.2, 16.3, 16.5).
 *
 * How the view wires it to an `<input>` (task 16.5):
 *
 * 1. Keep the state in a ref (or a reducer) so that fast keystrokes see the latest text.
 * 2. In the keydown handler of the whole view: read `Date.now()`, build the key with
 *    `toKeyInput(event.nativeEvent, (t) => classifyKeyTarget(t, (x) => x === inputRef.current))`,
 *    call `handleKey`, store the new state, then run the effects in order.
 * 3. In the `onChange` of the input: `setInputText(state, event.target.value)`.
 *    The browser edits the text while the input has focus; `handleKey` only takes over typing
 *    (Req 17.1) when the focus is on something else.
 * 4. Never move focus when recording (Req 17.4). The handler does not ask for it.
 *
 * Pure and framework-free: no React, no DOM.
 */
import type { RecordType } from '@open-timing/shared';
import type { KeyInput } from './key-input';
import {
  MAX_START_NUMBER_DIGITS,
  lookupStartNumber,
  lookupTransponderCode,
  type IndexableRegistration,
  type RegistrationIndex,
} from './registration-index';

/** The longest transponder code the input holds (the API accepts 100 characters). */
export const MAX_TRANSPONDER_CODE_LENGTH = 100;

/**
 * `start-number`: the input takes digits and the text is a start number.
 * `transponder`: the input takes any character sequence and the text is a Transponder_Code
 * (Req 17.11).
 */
export type InputMode = 'start-number' | 'transponder';

export interface RecordingInputState {
  readonly mode: InputMode;
  /** What the Start_Number_Input holds. Only digits in start-number mode. */
  readonly text: string;
}

export function createInputState(mode: InputMode = 'start-number'): RecordingInputState {
  return { mode, text: '' };
}

export interface RecordingSettings<R extends IndexableRegistration = IndexableRegistration> {
  /** `KeyboardEvent.key` of the Recording_Key; F5 unless configured (Req 17.7). */
  readonly recordingKey: string;
  /** The Record_Type that the view currently records. */
  readonly recordType: RecordType;
  /** Start number and transponder lookup, built once with `buildRegistrationIndex`. */
  readonly index: RegistrationIndex<R>;
  /**
   * The effective Max_Records_Per_Number of the event (Req 16.5, 16.7). Without it, no
   * maximum warning is given.
   */
  readonly maxRecordsPerNumber?: number | undefined;
  /** Stored Time_Records of `type` for a start number (Req 16.4). Needed for the maximum warning. */
  readonly countRecords?: ((startNumber: number, type: RecordType) => number) | undefined;
}

export type RecordingTrigger = 'enter' | 'recording-key';

/** A Time_Record to store, without the device timestamp and clock data the view adds. */
export interface RecordRequest {
  readonly type: RecordType;
  readonly trigger: RecordingTrigger;
  /**
   * The typed start number. Also present when no registration has it, so that the upload can
   * let the backend try to link it (the registration list of an offline device can be stale).
   */
  readonly startNumber?: number;
  /** The character sequence of Transponder_Mode (Req 17.11). */
  readonly transponderCode?: string;
  /** Set when the registration is known on this device. */
  readonly registrationId?: string;
  /** True exactly when `registrationId` is missing: an Unassigned_Time_Record on this device. */
  readonly unassigned: boolean;
}

export type RecordingWarning =
  /** The typed start number belongs to no registration of the event (Req 16.2, 16.3). */
  | { readonly kind: 'unknown-start-number'; readonly text: string; readonly startNumber?: number }
  /** The stored records of the type already reach the maximum (Req 16.5). The record is still made. */
  | {
      readonly kind: 'max-records-reached';
      readonly startNumber: number;
      readonly count: number;
      readonly max: number;
    }
  /** The transponder code belongs to no registration of the event (Req 17.13). */
  | { readonly kind: 'unknown-transponder-code'; readonly transponderCode: string };

export type RecordingEffect =
  | { readonly kind: 'preventDefault' }
  | { readonly kind: 'record'; readonly record: RecordRequest }
  | { readonly kind: 'clearInput' }
  | { readonly kind: 'warn'; readonly warning: RecordingWarning };

export interface KeyResult {
  readonly state: RecordingInputState;
  readonly effects: readonly RecordingEffect[];
}

// --- the text of the input -------------------------------------------------------------------

/** Keeps what the mode accepts: digits in start-number mode, characters without whitespace otherwise. */
export function sanitizeInputText(mode: InputMode, text: string): string {
  return mode === 'start-number'
    ? text.replace(/[^0-9]/g, '').slice(0, MAX_START_NUMBER_DIGITS)
    : text.replace(/\s/g, '').slice(0, MAX_TRANSPONDER_CODE_LENGTH);
}

/**
 * The text after the browser edited the input (call it from `onChange`). Characters that the
 * mode does not accept are dropped (digits only for start numbers, Req 17.1).
 */
export function setInputText(state: RecordingInputState, text: string): RecordingInputState {
  const next = sanitizeInputText(state.mode, text);
  return next === state.text ? state : { mode: state.mode, text: next };
}

/**
 * Switches between start-number and transponder mode (Req 17.11). A change clears the text,
 * because half a start number is no transponder code and the other way round.
 */
export function setInputMode(state: RecordingInputState, mode: InputMode): RecordingInputState {
  return mode === state.mode ? state : { mode, text: '' };
}

// --- what the input holds --------------------------------------------------------------------

/** What the current text means. The view shows it while the timekeeper types (Req 16.1 to 16.5). */
export type InputInspection<R extends IndexableRegistration = IndexableRegistration> =
  | { readonly kind: 'empty' }
  | {
      readonly kind: 'start-number';
      readonly startNumber: number;
      readonly registration: R;
      /** Stored records of the current type for the number; undefined without `countRecords`. */
      readonly recordCount: number | undefined;
      readonly maxRecords: number | undefined;
      /** `recordCount` is equal to or greater than `maxRecords` (Req 16.5). */
      readonly maxReached: boolean;
    }
  | {
      readonly kind: 'unknown-start-number';
      readonly text: string;
      readonly startNumber?: number;
    }
  | {
      readonly kind: 'transponder-code';
      readonly transponderCode: string;
      readonly registration?: R;
    };

/**
 * Looks at the text of the input without changing anything. `handleKey` uses the same function
 * to decide what to record and warn about, so the live display and the record agree.
 */
export function inspectInput<R extends IndexableRegistration>(
  state: RecordingInputState,
  settings: RecordingSettings<R>,
): InputInspection<R> {
  if (state.text === '') return { kind: 'empty' };
  if (state.mode === 'transponder') {
    const registration = lookupTransponderCode(settings.index, state.text);
    return registration === undefined
      ? { kind: 'transponder-code', transponderCode: state.text }
      : { kind: 'transponder-code', transponderCode: state.text, registration };
  }
  const lookup = lookupStartNumber(settings.index, state.text);
  if (lookup.kind === 'empty') return { kind: 'empty' };
  if (lookup.kind === 'unknown') {
    return lookup.startNumber === undefined
      ? { kind: 'unknown-start-number', text: lookup.text }
      : { kind: 'unknown-start-number', text: lookup.text, startNumber: lookup.startNumber };
  }
  const recordCount = settings.countRecords?.(lookup.startNumber, settings.recordType);
  const maxRecords = settings.maxRecordsPerNumber;
  return {
    kind: 'start-number',
    startNumber: lookup.startNumber,
    registration: lookup.registration,
    recordCount,
    maxRecords,
    maxReached: recordCount !== undefined && maxRecords !== undefined && recordCount >= maxRecords,
  };
}

// --- key handling ----------------------------------------------------------------------------

function unchanged(state: RecordingInputState): KeyResult {
  return { state, effects: [] };
}

/** The handled key must not also do its default action. */
function handled(result: KeyResult): KeyResult {
  return { state: result.state, effects: [{ kind: 'preventDefault' }, ...result.effects] };
}

function recordEffect(
  type: RecordType,
  trigger: RecordingTrigger,
  fields: { startNumber?: number; transponderCode?: string; registrationId?: string },
): RecordingEffect {
  return {
    kind: 'record',
    record: {
      type,
      trigger,
      ...(fields.startNumber !== undefined ? { startNumber: fields.startNumber } : {}),
      ...(fields.transponderCode !== undefined ? { transponderCode: fields.transponderCode } : {}),
      ...(fields.registrationId !== undefined ? { registrationId: fields.registrationId } : {}),
      unassigned: fields.registrationId === undefined,
    },
  };
}

/** Records for the current text, as Enter or the Recording_Key. The key is no repeat. */
function recordFromInput<R extends IndexableRegistration>(
  state: RecordingInputState,
  trigger: RecordingTrigger,
  settings: RecordingSettings<R>,
): KeyResult {
  const type = settings.recordType;

  if (state.mode === 'transponder' && trigger === 'recording-key') {
    // The text is a transponder read in progress, not a start number. Record without it and
    // leave it for the Enter that ends it.
    return { state, effects: [recordEffect(type, trigger, {})] };
  }

  const inspection = inspectInput(state, settings);
  const cleared: RecordingInputState = { mode: state.mode, text: '' };

  switch (inspection.kind) {
    case 'empty':
      // Req 17.3, 17.6: nothing typed, an Unassigned_Time_Record. In transponder mode an
      // Enter without a sequence is no read at all (a reader may send an extra line end).
      return state.mode === 'transponder'
        ? unchanged(state)
        : { state, effects: [recordEffect(type, trigger, {})] };

    case 'start-number': {
      const effects: RecordingEffect[] = [
        recordEffect(type, trigger, {
          startNumber: inspection.startNumber,
          registrationId: inspection.registration.id,
        }),
        { kind: 'clearInput' },
      ];
      const { recordCount, maxRecords } = inspection;
      if (inspection.maxReached && recordCount !== undefined && maxRecords !== undefined) {
        effects.push({
          kind: 'warn',
          warning: {
            kind: 'max-records-reached',
            startNumber: inspection.startNumber,
            count: recordCount,
            max: maxRecords,
          },
        });
      }
      return { state: cleared, effects };
    }

    case 'unknown-start-number':
      return {
        state: cleared,
        effects: [
          recordEffect(type, trigger, {
            ...(inspection.startNumber !== undefined
              ? { startNumber: inspection.startNumber }
              : {}),
          }),
          { kind: 'clearInput' },
          {
            kind: 'warn',
            warning:
              inspection.startNumber === undefined
                ? { kind: 'unknown-start-number', text: inspection.text }
                : {
                    kind: 'unknown-start-number',
                    text: inspection.text,
                    startNumber: inspection.startNumber,
                  },
          },
        ],
      };

    case 'transponder-code': {
      const effects: RecordingEffect[] = [
        recordEffect(type, trigger, {
          transponderCode: inspection.transponderCode,
          ...(inspection.registration !== undefined
            ? { registrationId: inspection.registration.id }
            : {}),
        }),
        { kind: 'clearInput' },
      ];
      if (inspection.registration === undefined) {
        effects.push({
          kind: 'warn',
          warning: {
            kind: 'unknown-transponder-code',
            transponderCode: inspection.transponderCode,
          },
        });
      }
      return { state: cleared, effects };
    }
  }
}

function matchesRecordingKey(pressed: string, configured: string): boolean {
  if (pressed === configured) return true;
  // Single characters ignore case, so a configured "x" also matches "X" with Shift.
  return (
    Array.from(pressed).length === 1 &&
    Array.from(configured).length === 1 &&
    pressed.toLowerCase() === configured.toLowerCase()
  );
}

/** No Ctrl, Alt or Meta: a shortcut of the browser or the system, not a key for the view. */
function hasCommandModifier(input: KeyInput): boolean {
  return input.ctrlKey || input.altKey || input.metaKey;
}

/**
 * True when the key can produce a character: no modifier, or AltGr (reported as Ctrl and Alt
 * together on Windows).
 */
function canTypeCharacters(input: KeyInput): boolean {
  return !input.metaKey && input.ctrlKey === input.altKey;
}

/**
 * Handles one keydown of the timekeeping view.
 *
 * | Key | Result |
 * | --- | --- |
 * | Recording_Key | Records (Req 17.4) with the typed start number or unassigned (Req 17.5, 17.6). |
 * | Enter | Same for a start number or empty input (Req 17.2, 17.3); records the typed sequence as Transponder_Code in transponder mode (Req 17.11). |
 * | Digit, or any character in transponder mode | Typed into the input when the focus is elsewhere (Req 17.1). In the input the browser types. |
 * | Backspace | Removes the last character when the focus is elsewhere. |
 *
 * A key that is held down (`repeat`) never records, but its default action is still prevented,
 * so a held F5 does not reload the page. A key during IME composition is ignored completely.
 * Enter in another text field or on a button is left to that element.
 */
export function handleKey<R extends IndexableRegistration>(
  state: RecordingInputState,
  input: KeyInput,
  settings: RecordingSettings<R>,
): KeyResult {
  if (input.composing) return unchanged(state);

  if (!hasCommandModifier(input) && matchesRecordingKey(input.key, settings.recordingKey)) {
    // The Recording_Key works wherever the focus is and leaves the focus alone (Req 17.4).
    return handled(
      input.repeat ? unchanged(state) : recordFromInput(state, 'recording-key', settings),
    );
  }

  if (!hasCommandModifier(input) && input.key === 'Enter') {
    // Another field or a button keeps its own Enter.
    if (input.target === 'other-field' || input.target === 'control') return unchanged(state);
    return handled(input.repeat ? unchanged(state) : recordFromInput(state, 'enter', settings));
  }

  if (!canTypeCharacters(input)) return unchanged(state);

  // The browser edits the text of the input itself (the view calls setInputText from onChange),
  // and another text field keeps its own typing. Only elsewhere does the handler type.
  const browserTypes = input.target === 'start-number-input' || input.target === 'other-field';

  if (input.key === 'Backspace') {
    if (browserTypes || state.text === '') return unchanged(state);
    return handled({ state: { mode: state.mode, text: state.text.slice(0, -1) }, effects: [] });
  }

  if (Array.from(input.key).length !== 1) return unchanged(state);

  if (state.mode === 'start-number') {
    if (!/^[0-9]$/.test(input.key)) {
      // Digits only (Req 17.1): the input does not take any other character.
      return input.target === 'start-number-input' ? handled(unchanged(state)) : unchanged(state);
    }
  } else if (/\s/.test(input.key)) {
    return unchanged(state);
  }
  if (browserTypes) return unchanged(state);

  return handled({ state: setInputText(state, state.text + input.key), effects: [] });
}
