/** Helpers shared by the tests of the recording input. Not imported by the app. */
import type { KeyInput } from './key-input';
import {
  buildRegistrationIndex,
  type IndexableRegistration,
  type RegistrationIndex,
} from './registration-index';
import type { RecordingEffect, RecordingSettings } from './recording-input';

/** A key press with no modifier, no repeat, outside any field, unless `overrides` say otherwise. */
export function key(name: string, overrides: Partial<KeyInput> = {}): KeyInput {
  return {
    key: name,
    repeat: false,
    composing: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    target: 'other',
    ...overrides,
  };
}

export const registrations: IndexableRegistration[] = [
  { id: 'reg-1', startNumber: 1, transponderCode: 'AB12' },
  { id: 'reg-7', startNumber: 7 },
  { id: 'reg-42', startNumber: 42, transponderCode: '0xCAFE' },
  { id: 'reg-no-number', transponderCode: 'NONUMBER' },
];

export function settings(
  overrides: Partial<RecordingSettings> = {},
  index: RegistrationIndex = buildRegistrationIndex(registrations),
): RecordingSettings {
  return { recordingKey: 'F5', recordType: 'finish', index, ...overrides };
}

/** The effects of one kind, in order. */
export function effectsOfKind<K extends RecordingEffect['kind']>(
  effects: readonly RecordingEffect[],
  kind: K,
): Extract<RecordingEffect, { kind: K }>[] {
  return effects.filter((e): e is Extract<RecordingEffect, { kind: K }> => e.kind === kind);
}
