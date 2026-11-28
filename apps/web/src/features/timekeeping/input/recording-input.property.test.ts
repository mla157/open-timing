import type { RecordType } from '@open-timing/shared';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { KeyInput, KeyTarget } from './key-input';
import {
  createInputState,
  handleKey,
  setInputText,
  type RecordingInputState,
  type RecordingSettings,
} from './recording-input';
import { buildRegistrationIndex, type IndexableRegistration } from './registration-index';
import { effectsOfKind, key } from './test-support';

const runs = { numRuns: 200 };

// --- generators -----------------------------------------------------------------------------

/** A set of registrations with distinct start numbers 1 to 60 and ids derived from the number. */
const registrationsArb: fc.Arbitrary<IndexableRegistration[]> = fc
  .uniqueArray(fc.integer({ min: 1, max: 60 }), { maxLength: 25 })
  .map((numbers) => numbers.map((n) => ({ id: `reg-${n}`, startNumber: n })));

const recordTypeArb = fc.constantFrom<RecordType>('start', 'finish');
const recordingKeyArb = fc.constantFrom('F5', 'F8', 'PageDown', 'MediaPlayPause');
const digitArb = fc.constantFrom('0', '1', '2', '3', '4', '5', '6', '7', '8', '9');
/** Keys that are neither a digit, Backspace, Enter, nor any of the Recording_Keys above. */
const noiseKeyArb = fc.constantFrom(
  'a',
  'x',
  ' ',
  '-',
  'Tab',
  'ArrowLeft',
  'Shift',
  'F1',
  'Escape',
);

type Step =
  | { kind: 'digit'; digit: string; target: 'other' | 'control' }
  | { kind: 'digit-in-input'; digit: string }
  | { kind: 'number'; n: number }
  | { kind: 'backspace' }
  | { kind: 'trigger'; via: 'enter' | 'recording-key'; target: KeyTarget }
  | { kind: 'noise'; key: string; target: KeyTarget };

const stepArb: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant('digit' as const),
      digit: digitArb,
      target: fc.constantFrom('other' as const, 'control' as const),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({ kind: fc.constant('digit-in-input' as const), digit: digitArb }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant('number' as const),
      n: fc.integer({ min: 1, max: 70 }),
    }),
  },
  { weight: 1, arbitrary: fc.constant({ kind: 'backspace' as const }) },
  {
    weight: 4,
    arbitrary: fc.oneof(
      // Enter records from the input and from the page body; a button or another field keeps it.
      fc.record({
        kind: fc.constant('trigger' as const),
        via: fc.constant('enter' as const),
        target: fc.constantFrom<KeyTarget>('start-number-input', 'other'),
      }),
      // The Recording_Key records wherever the focus is.
      fc.record({
        kind: fc.constant('trigger' as const),
        via: fc.constant('recording-key' as const),
        target: fc.constantFrom<KeyTarget>('start-number-input', 'other-field', 'control', 'other'),
      }),
    ),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('noise' as const),
      key: noiseKeyArb,
      target: fc.constantFrom<KeyTarget>('start-number-input', 'other-field', 'control', 'other'),
    }),
  },
);

// --- Property 18 ----------------------------------------------------------------------------

describe('Feature: open-timing, Property 18: Recording links or leaves unassigned by input state', () => {
  it('links to the typed start number and clears the input, or records unassigned when empty', () => {
    fc.assert(
      fc.property(
        registrationsArb,
        recordTypeArb,
        recordingKeyArb,
        fc.array(stepArb, { maxLength: 60 }),
        (registrations, recordType, recordingKey, steps) => {
          const settings: RecordingSettings = {
            recordingKey,
            recordType,
            index: buildRegistrationIndex(registrations),
          };
          const known = new Map<number | undefined, string>(
            registrations.map((r) => [r.startNumber, r.id]),
          );

          let state: RecordingInputState = createInputState();
          // The model of what the input holds: up to nine digits.
          let typed = '';
          const typeDigit = (digit: string) => {
            if (typed.length < 9) typed += digit;
          };
          const apply = (input: KeyInput) => {
            const result = handleKey(state, input, settings);
            state = result.state;
            return result;
          };

          for (const step of steps) {
            switch (step.kind) {
              case 'digit': {
                const result = apply(key(step.digit, { target: step.target }));
                typeDigit(step.digit);
                expect(effectsOfKind(result.effects, 'record')).toEqual([]);
                break;
              }
              case 'digit-in-input': {
                // The browser types it, then the view passes the new value on (onChange).
                const result = apply(key(step.digit, { target: 'start-number-input' }));
                expect(result.effects).toEqual([]);
                state = setInputText(state, state.text + step.digit);
                typeDigit(step.digit);
                break;
              }
              case 'number': {
                for (const digit of String(step.n)) {
                  apply(key(digit));
                  typeDigit(digit);
                }
                break;
              }
              case 'backspace': {
                apply(key('Backspace'));
                typed = typed.slice(0, -1);
                break;
              }
              case 'noise': {
                const result = apply(key(step.key, { target: step.target }));
                // No record without Enter or the Recording_Key.
                expect(effectsOfKind(result.effects, 'record')).toEqual([]);
                break;
              }
              case 'trigger': {
                const before = typed;
                const result = apply(
                  key(step.via === 'enter' ? 'Enter' : recordingKey, { target: step.target }),
                );
                const records = effectsOfKind(result.effects, 'record');
                expect(records).toHaveLength(1);
                const record = records[0]!.record;
                expect(record.type).toBe(recordType);
                expect(record.trigger).toBe(step.via);
                expect(result.effects[0]).toEqual({ kind: 'preventDefault' });

                if (before === '') {
                  // Req 17.3, 17.6: nothing typed, an unassigned record.
                  expect(record.unassigned).toBe(true);
                  expect(record.registrationId).toBeUndefined();
                  expect(record.startNumber).toBeUndefined();
                  expect(effectsOfKind(result.effects, 'clearInput')).toEqual([]);
                } else {
                  // Req 17.2, 17.5: the typed number, linked when a registration has it.
                  const number = Number(before);
                  const id = known.get(number);
                  if (id !== undefined) {
                    expect(record.registrationId).toBe(id);
                    expect(record.startNumber).toBe(number);
                    expect(record.unassigned).toBe(false);
                    expect(effectsOfKind(result.effects, 'warn')).toEqual([]);
                  } else {
                    expect(record.registrationId).toBeUndefined();
                    expect(record.unassigned).toBe(true);
                    expect(record.startNumber).toBe(number >= 1 ? number : undefined);
                    expect(
                      effectsOfKind(result.effects, 'warn').map((w) => w.warning.kind),
                    ).toEqual(['unknown-start-number']);
                  }
                  // The input is cleared after recording.
                  expect(effectsOfKind(result.effects, 'clearInput')).toHaveLength(1);
                }
                expect(result.state.text).toBe('');
                typed = '';
                break;
              }
            }
            // The state always holds exactly what the model says was typed.
            expect(state.text).toBe(typed);
            expect(state.mode).toBe('start-number');
          }
        },
      ),
      runs,
    );
  });

  it('gives Enter and the Recording_Key the same record and the same new state', () => {
    fc.assert(
      fc.property(
        registrationsArb,
        recordTypeArb,
        recordingKeyArb,
        fc.string({ unit: digitArb, maxLength: 9 }),
        fc.constantFrom<KeyTarget>('start-number-input', 'other'),
        (registrations, recordType, recordingKey, text, target) => {
          const settings: RecordingSettings = {
            recordingKey,
            recordType,
            index: buildRegistrationIndex(registrations),
          };
          const state = setInputText(createInputState(), text);
          const byEnter = handleKey(state, key('Enter', { target }), settings);
          const byKey = handleKey(state, key(recordingKey, { target }), settings);

          expect(byKey.state).toEqual(byEnter.state);
          expect(byKey.state.text).toBe('');
          const enterRecord = effectsOfKind(byEnter.effects, 'record')[0]!.record;
          const keyRecord = effectsOfKind(byKey.effects, 'record')[0]!.record;
          expect({ ...keyRecord, trigger: 'enter' }).toEqual(enterRecord);
          expect(keyRecord.trigger).toBe('recording-key');
        },
      ),
      runs,
    );
  });
});

// --- further properties of the same module --------------------------------------------------

describe('Recording input: only Enter and the Recording_Key record', () => {
  const stateArb: fc.Arbitrary<RecordingInputState> = fc.oneof(
    fc
      .string({ unit: digitArb, maxLength: 9 })
      .map((text) => setInputText(createInputState(), text)),
    fc
      .string({ unit: fc.constantFrom('A', 'b', '7', 'F', '0'), maxLength: 12 })
      .map((text) => setInputText(createInputState('transponder'), text)),
  );
  const anyKeyArb = fc.oneof(
    noiseKeyArb,
    digitArb,
    fc.constantFrom('Backspace', 'Delete', 'Process', 'Unidentified'),
    fc.string({ maxLength: 4 }),
  );
  const modifiersArb = fc.record({
    ctrlKey: fc.boolean(),
    altKey: fc.boolean(),
    metaKey: fc.boolean(),
    target: fc.constantFrom<KeyTarget>('start-number-input', 'other-field', 'control', 'other'),
  });

  it('records nothing for any other key', () => {
    fc.assert(
      fc.property(
        stateArb,
        anyKeyArb,
        modifiersArb,
        recordTypeArb,
        (state, name, mods, recordType) => {
          fc.pre(name !== 'Enter' && name !== 'F5');
          const result = handleKey(state, key(name, mods), {
            recordingKey: 'F5',
            recordType,
            index: buildRegistrationIndex([]),
          });
          expect(effectsOfKind(result.effects, 'record')).toEqual([]);
        },
      ),
      runs,
    );
  });

  it('records nothing for a held key or during IME composition', () => {
    fc.assert(
      fc.property(
        stateArb,
        fc.constantFrom('Enter', 'F5', '1', 'a'),
        modifiersArb,
        fc.constantFrom<'repeat' | 'composing'>('repeat', 'composing'),
        (state, name, mods, flag) => {
          const result = handleKey(
            state,
            key(name, { ...mods, repeat: flag === 'repeat', composing: flag === 'composing' }),
            { recordingKey: 'F5', recordType: 'finish', index: buildRegistrationIndex([]) },
          );
          expect(effectsOfKind(result.effects, 'record')).toEqual([]);
          if (flag === 'composing') expect(result).toEqual({ state, effects: [] });
        },
      ),
      runs,
    );
  });

  it('records nothing for Enter or the Recording_Key with Ctrl, Alt or Meta', () => {
    fc.assert(
      fc.property(
        stateArb,
        fc.constantFrom('Enter', 'F5'),
        modifiersArb.filter((m) => m.ctrlKey || m.altKey || m.metaKey),
        (state, name, mods) => {
          const result = handleKey(state, key(name, mods), {
            recordingKey: 'F5',
            recordType: 'finish',
            index: buildRegistrationIndex([]),
          });
          expect(result).toEqual({ state, effects: [] });
        },
      ),
      runs,
    );
  });
});

describe('Recording input: Transponder_Mode records the sequence terminated by Enter (Req 17.11)', () => {
  const codeArb = fc.string({
    unit: fc.constantFrom(...'0123456789ABCDEFabcdef-_:'.split('')),
    minLength: 1,
    maxLength: 30,
  });

  it('records exactly the typed sequence, linked when a registration holds it, then clears', () => {
    fc.assert(
      fc.property(
        codeArb,
        fc.boolean(),
        recordTypeArb,
        fc.constantFrom<'other' | 'control'>('other', 'control'),
        (code, registered, recordType, target) => {
          const index = buildRegistrationIndex(
            registered ? [{ id: 'reg-x', startNumber: 3, transponderCode: code }] : [],
          );
          const settings: RecordingSettings = { recordingKey: 'F5', recordType, index };
          let state = createInputState('transponder');
          for (const char of code) {
            const result = handleKey(state, key(char, { target }), settings);
            expect(effectsOfKind(result.effects, 'record')).toEqual([]);
            state = result.state;
          }
          expect(state.text).toBe(code);

          const result = handleKey(state, key('Enter'), settings);
          const records = effectsOfKind(result.effects, 'record');
          expect(records).toHaveLength(1);
          const record = records[0]!.record;
          expect(record.transponderCode).toBe(code);
          expect(record.type).toBe(recordType);
          expect(record.unassigned).toBe(!registered);
          expect(record.registrationId).toBe(registered ? 'reg-x' : undefined);
          expect(result.state).toEqual({ mode: 'transponder', text: '' });
        },
      ),
      runs,
    );
  });
});
