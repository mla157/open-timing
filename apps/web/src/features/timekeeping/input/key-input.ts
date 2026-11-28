/**
 * The keyboard side of the recording input: the plain key description the handler works on,
 * the mapping from a DOM `KeyboardEvent` (or any object shaped like one), and the rules for the
 * configurable Recording_Key (Req 17.4, 17.7).
 *
 * Pure and framework-free: no React, no DOM types. The DOM is only touched through duck typing.
 */

/** The key a push-button or foot switch emulates unless the timekeeper configured another (Req 17.7). */
export const DEFAULT_RECORDING_KEY = 'F5';

/**
 * Where the key was pressed. The handler needs it because a key does different things in
 * different elements.
 *
 * - `start-number-input`: the input of the timekeeping view. The browser edits its text (the
 *   view passes the new value to `setInputText`); the handler only records.
 * - `other-field`: another text field, textarea or select. Typing and Enter belong to it.
 * - `control`: a button, link or similar. The browser activates it with Enter, so the handler
 *   leaves Enter alone there.
 * - `other`: the page body or a non-interactive element. The handler takes every key.
 */
export type KeyTarget = 'start-number-input' | 'other-field' | 'control' | 'other';

/** What the handler needs to know about one key press. */
export interface KeyInput {
  /** `KeyboardEvent.key`, for example "5", "Enter", "F5", "Backspace". */
  readonly key: string;
  /** The key is held down and the browser repeats it (`KeyboardEvent.repeat`). */
  readonly repeat: boolean;
  /** An input method editor is composing text; the key belongs to the IME. */
  readonly composing: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
  readonly target: KeyTarget;
}

/** The members of a DOM `KeyboardEvent` that {@link toKeyInput} reads. */
export interface KeyboardEventLike {
  key: string;
  repeat?: boolean;
  isComposing?: boolean;
  /** 229 is what browsers report for keys that the IME consumes. */
  keyCode?: number;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  target?: unknown;
}

/**
 * Maps a `KeyboardEvent` to a {@link KeyInput}. For a React event, pass `event.nativeEvent`.
 *
 * `classifyTarget` decides the {@link KeyTarget} from `event.target`; the default treats every
 * target as `other`. Use {@link classifyKeyTarget} to get the usual answer.
 */
export function toKeyInput(
  event: KeyboardEventLike,
  classifyTarget: (target: unknown) => KeyTarget = () => 'other',
): KeyInput {
  return {
    key: event.key,
    repeat: event.repeat === true,
    // `Process` and keyCode 229 are what browsers send while an IME handles the key, also in
    // browsers that do not set `isComposing` on the keydown that ends a composition.
    composing: event.isComposing === true || event.key === 'Process' || event.keyCode === 229,
    ctrlKey: event.ctrlKey === true,
    altKey: event.altKey === true,
    metaKey: event.metaKey === true,
    target: classifyTarget(event.target),
  };
}

/** Input types that behave like buttons: Enter activates or submits instead of editing. */
const BUTTON_LIKE_INPUT_TYPES = new Set([
  'button',
  'submit',
  'reset',
  'image',
  'checkbox',
  'radio',
  'range',
  'color',
  'file',
]);

interface ElementLike {
  tagName?: unknown;
  type?: unknown;
  isContentEditable?: unknown;
  getAttribute?: (name: string) => unknown;
}

/**
 * Classifies a DOM event target by duck typing (so it works without a DOM type in this file).
 * `isStartNumberInput` answers whether the target is the input of the timekeeping view, for
 * example `(target) => target === inputRef.current`.
 */
export function classifyKeyTarget(
  target: unknown,
  isStartNumberInput: (target: unknown) => boolean,
): KeyTarget {
  if (isStartNumberInput(target)) return 'start-number-input';
  if (typeof target !== 'object' || target === null) return 'other';
  const element = target as ElementLike;
  if (element.isContentEditable === true) return 'other-field';
  const tag = typeof element.tagName === 'string' ? element.tagName.toUpperCase() : '';
  if (tag === 'TEXTAREA' || tag === 'SELECT') return 'other-field';
  if (tag === 'INPUT') {
    const type = typeof element.type === 'string' ? element.type.toLowerCase() : 'text';
    return BUTTON_LIKE_INPUT_TYPES.has(type) ? 'control' : 'other-field';
  }
  if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') return 'control';
  if (typeof element.getAttribute === 'function') {
    const role = element.getAttribute('role');
    if (role === 'button' || role === 'link' || role === 'tab' || role === 'switch') {
      return 'control';
    }
  }
  return 'other';
}

/**
 * Keys that cannot serve as the Recording_Key: the ones that already do something in the
 * view, modifiers, and keys that are no real key press.
 */
const UNUSABLE_RECORDING_KEYS = new Set([
  'Enter',
  'Tab',
  'Escape',
  'Backspace',
  'Delete',
  'Shift',
  'Control',
  'Alt',
  'AltGraph',
  'Meta',
  'OS',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'Fn',
  'FnLock',
  'Dead',
  'Process',
  'Unidentified',
  'Compose',
]);

/**
 * True when `key` (a `KeyboardEvent.key` value) can be the Recording_Key (Req 17.7).
 * Only named keys qualify (F-keys, PageDown, media keys, and so on). A character key would
 * collide with typing a start number or a transponder code (Req 17.1, 17.11).
 */
export function isValidRecordingKey(key: string): boolean {
  return Array.from(key).length > 1 && !UNUSABLE_RECORDING_KEYS.has(key);
}

/** The configured key if it is usable, otherwise {@link DEFAULT_RECORDING_KEY}. */
export function resolveRecordingKey(configured: string | null | undefined): string {
  return configured !== null && configured !== undefined && isValidRecordingKey(configured)
    ? configured
    : DEFAULT_RECORDING_KEY;
}
