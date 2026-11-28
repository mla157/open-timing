import { describe, expect, it } from 'vitest';
import {
  MAX_TRANSPONDER_CODE_LENGTH,
  createInputState,
  handleKey,
  inspectInput,
  sanitizeInputText,
  setInputMode,
  setInputText,
  type RecordingInputState,
} from './recording-input';
import { effectsOfKind, key, settings } from './test-support';

const withText = (text: string, mode: RecordingInputState['mode'] = 'start-number') =>
  setInputText(createInputState(mode), text);

describe('typing digits (Req 17.1)', () => {
  it('enters a digit pressed while the focus is elsewhere into the input', () => {
    const result = handleKey(createInputState(), key('4'), settings());
    expect(result.state).toEqual({ mode: 'start-number', text: '4' });
    expect(result.effects).toEqual([{ kind: 'preventDefault' }]);
  });

  it('builds a number from several digits, also from the numeric keypad', () => {
    let state = createInputState();
    for (const digit of ['1', '2', '3']) state = handleKey(state, key(digit), settings()).state;
    expect(state.text).toBe('123');
  });

  it('also types when a button has the focus', () => {
    const result = handleKey(createInputState(), key('9', { target: 'control' }), settings());
    expect(result.state.text).toBe('9');
  });

  it('leaves a digit to the browser when the input itself has the focus', () => {
    const state = withText('1');
    const result = handleKey(state, key('2', { target: 'start-number-input' }), settings());
    expect(result.state).toBe(state);
    expect(result.effects).toEqual([]);
  });

  it('leaves a digit to another text field', () => {
    const state = createInputState();
    const result = handleKey(state, key('2', { target: 'other-field' }), settings());
    expect(result.state).toBe(state);
    expect(result.effects).toEqual([]);
  });

  it('takes no letter or symbol into the input, and stops the browser from typing it there', () => {
    const state = withText('12');
    for (const char of ['a', 'Z', ' ', '-', '.', '+', '٣']) {
      const inInput = handleKey(state, key(char, { target: 'start-number-input' }), settings());
      expect(inInput.state).toBe(state);
      expect(inInput.effects).toEqual([{ kind: 'preventDefault' }]);
      const elsewhere = handleKey(state, key(char), settings());
      expect(elsewhere.state).toBe(state);
      expect(elsewhere.effects).toEqual([]);
    }
  });

  it('ignores digits with Ctrl, Alt or Meta (shortcuts), but types with AltGr', () => {
    const state = createInputState();
    for (const mod of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }]) {
      const result = handleKey(state, key('5', mod), settings());
      expect(result.state).toBe(state);
      expect(result.effects).toEqual([]);
    }
    const altGr = handleKey(state, key('5', { ctrlKey: true, altKey: true }), settings());
    expect(altGr.state.text).toBe('5');
  });

  it('accepts at most nine digits and swallows the rest', () => {
    const state = withText('123456789');
    const result = handleKey(state, key('0'), settings());
    expect(result.state).toBe(state);
    expect(result.effects).toEqual([{ kind: 'preventDefault' }]);
  });

  it('removes the last digit with Backspace when the focus is elsewhere', () => {
    const result = handleKey(withText('123'), key('Backspace'), settings());
    expect(result.state.text).toBe('12');
    expect(result.effects).toEqual([{ kind: 'preventDefault' }]);
  });

  it('leaves Backspace to the browser in the input, and ignores it on empty text', () => {
    const state = withText('123');
    expect(
      handleKey(state, key('Backspace', { target: 'start-number-input' }), settings()),
    ).toEqual({
      state,
      effects: [],
    });
    const empty = createInputState();
    expect(handleKey(empty, key('Backspace'), settings())).toEqual({ state: empty, effects: [] });
  });

  it('gives only digits from text the browser typed (setInputText)', () => {
    const state = createInputState();
    expect(setInputText(state, '12ab-3').text).toBe('123');
    expect(setInputText(state, '1234567890123').text).toBe('123456789');
    expect(setInputText(state, '')).toBe(state);
    const typed = withText('12');
    expect(setInputText(typed, '12')).toBe(typed);
  });
});

describe('Enter with a start number (Req 17.2)', () => {
  it('records for the registration of the start number and clears the input', () => {
    const result = handleKey(withText('7'), key('Enter'), settings());
    expect(result.effects).toEqual([
      { kind: 'preventDefault' },
      {
        kind: 'record',
        record: {
          type: 'finish',
          trigger: 'enter',
          startNumber: 7,
          registrationId: 'reg-7',
          unassigned: false,
        },
      },
      { kind: 'clearInput' },
    ]);
    expect(result.state).toEqual({ mode: 'start-number', text: '' });
  });

  it('records the current Record_Type', () => {
    const start = handleKey(withText('7'), key('Enter'), settings({ recordType: 'start' }));
    expect(effectsOfKind(start.effects, 'record')[0]?.record.type).toBe('start');
    const finish = handleKey(withText('7'), key('Enter'), settings({ recordType: 'finish' }));
    expect(effectsOfKind(finish.effects, 'record')[0]?.record.type).toBe('finish');
  });

  it('records from the input itself and from the page body', () => {
    for (const target of ['start-number-input', 'other'] as const) {
      const result = handleKey(withText('42'), key('Enter', { target }), settings());
      expect(effectsOfKind(result.effects, 'record')).toHaveLength(1);
      expect(result.state.text).toBe('');
    }
  });

  it('uses the number without leading zeros', () => {
    const result = handleKey(withText('007'), key('Enter'), settings());
    expect(effectsOfKind(result.effects, 'record')[0]?.record).toMatchObject({
      startNumber: 7,
      registrationId: 'reg-7',
    });
  });
});

describe('Enter with an empty input (Req 17.3)', () => {
  it('records an Unassigned_Time_Record of the current Record_Type', () => {
    const state = createInputState();
    const result = handleKey(state, key('Enter'), settings({ recordType: 'start' }));
    expect(result.effects).toEqual([
      { kind: 'preventDefault' },
      { kind: 'record', record: { type: 'start', trigger: 'enter', unassigned: true } },
    ]);
    expect(result.state).toBe(state);
  });
});

describe('Recording_Key (Req 17.4, 17.5, 17.6)', () => {
  it('records without a start number as an Unassigned_Time_Record (Req 17.6)', () => {
    const result = handleKey(createInputState(), key('F5'), settings());
    expect(result.effects).toEqual([
      { kind: 'preventDefault' },
      { kind: 'record', record: { type: 'finish', trigger: 'recording-key', unassigned: true } },
    ]);
  });

  it('links to the typed start number and clears the input (Req 17.5)', () => {
    const result = handleKey(withText('42'), key('F5'), settings());
    expect(result.effects).toEqual([
      { kind: 'preventDefault' },
      {
        kind: 'record',
        record: {
          type: 'finish',
          trigger: 'recording-key',
          startNumber: 42,
          registrationId: 'reg-42',
          unassigned: false,
        },
      },
      { kind: 'clearInput' },
    ]);
    expect(result.state.text).toBe('');
  });

  it('works wherever the focus is, and asks for no focus change (Req 17.4)', () => {
    for (const target of ['start-number-input', 'other-field', 'control', 'other'] as const) {
      const result = handleKey(createInputState(), key('F5', { target }), settings());
      expect(effectsOfKind(result.effects, 'record')).toHaveLength(1);
      // Only these effects exist; none of them moves the focus.
      expect(result.effects.map((e) => e.kind)).toEqual(['preventDefault', 'record']);
    }
  });

  it('prevents the default action, so F5 does not reload the page', () => {
    expect(handleKey(createInputState(), key('F5'), settings()).effects[0]).toEqual({
      kind: 'preventDefault',
    });
  });

  it('is not triggered with Ctrl, Alt or Meta (Ctrl+F5 reloads the page)', () => {
    const state = withText('7');
    for (const mod of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }]) {
      const result = handleKey(state, key('F5', mod), settings());
      expect(result).toEqual({ state, effects: [] });
    }
  });

  it('uses the configured key instead of F5 (Req 17.7)', () => {
    const custom = settings({ recordingKey: 'F8' });
    const pressed = handleKey(withText('7'), key('F8'), custom);
    expect(effectsOfKind(pressed.effects, 'record')).toHaveLength(1);
    expect(pressed.state.text).toBe('');

    const state = withText('7');
    expect(handleKey(state, key('F5'), custom)).toEqual({ state, effects: [] });
  });

  it('matches a configured character key without regard to case', () => {
    const custom = settings({ recordingKey: 'x' });
    expect(
      effectsOfKind(handleKey(createInputState(), key('X'), custom).effects, 'record'),
    ).toHaveLength(1);
  });

  it('takes precedence over typing when the configured key is a digit', () => {
    const custom = settings({ recordingKey: '5' });
    const result = handleKey(createInputState(), key('5'), custom);
    expect(effectsOfKind(result.effects, 'record')).toHaveLength(1);
    expect(result.state.text).toBe('');
  });
});

describe('unknown start numbers (Req 16.2, 16.3)', () => {
  it('records unassigned, keeps the typed number, warns, and clears the input', () => {
    const result = handleKey(withText('99'), key('Enter'), settings());
    expect(result.effects).toEqual([
      { kind: 'preventDefault' },
      {
        kind: 'record',
        record: { type: 'finish', trigger: 'enter', startNumber: 99, unassigned: true },
      },
      { kind: 'clearInput' },
      { kind: 'warn', warning: { kind: 'unknown-start-number', text: '99', startNumber: 99 } },
    ]);
    expect(result.state.text).toBe('');
  });

  it('behaves the same for the Recording_Key', () => {
    const result = handleKey(withText('99'), key('F5'), settings());
    expect(effectsOfKind(result.effects, 'record')[0]?.record).toMatchObject({
      trigger: 'recording-key',
      startNumber: 99,
      unassigned: true,
    });
    expect(effectsOfKind(result.effects, 'warn')).toHaveLength(1);
  });

  it('records unassigned without a number for 0, which is no start number', () => {
    const result = handleKey(withText('0'), key('Enter'), settings());
    expect(effectsOfKind(result.effects, 'record')[0]?.record).toEqual({
      type: 'finish',
      trigger: 'enter',
      unassigned: true,
    });
    expect(effectsOfKind(result.effects, 'warn')[0]?.warning).toEqual({
      kind: 'unknown-start-number',
      text: '0',
    });
  });

  it('gives no warning for a known number or an empty input', () => {
    expect(
      effectsOfKind(handleKey(withText('7'), key('Enter'), settings()).effects, 'warn'),
    ).toEqual([]);
    expect(
      effectsOfKind(handleKey(createInputState(), key('Enter'), settings()).effects, 'warn'),
    ).toEqual([]);
  });
});

describe('maximum records per number (Req 16.5, 16.6)', () => {
  const counts = (n: number) => ({
    maxRecordsPerNumber: 1,
    countRecords: (startNumber: number) => (startNumber === 7 ? n : 0),
  });

  it('warns when the stored count is equal to the maximum, and still records', () => {
    const result = handleKey(withText('7'), key('Enter'), settings(counts(1)));
    expect(effectsOfKind(result.effects, 'record')).toHaveLength(1);
    expect(effectsOfKind(result.effects, 'warn').map((w) => w.warning)).toEqual([
      { kind: 'max-records-reached', startNumber: 7, count: 1, max: 1 },
    ]);
    expect(result.state.text).toBe('');
  });

  it('warns when the stored count is above the maximum', () => {
    const result = handleKey(withText('7'), key('F5'), settings(counts(3)));
    expect(effectsOfKind(result.effects, 'warn')[0]?.warning).toMatchObject({ count: 3, max: 1 });
  });

  it('does not warn below the maximum', () => {
    const result = handleKey(withText('7'), key('Enter'), settings(counts(0)));
    expect(effectsOfKind(result.effects, 'warn')).toEqual([]);
  });

  it('asks the count for the current Record_Type', () => {
    const asked: [number, string][] = [];
    const countRecords = (startNumber: number, type: string) => {
      asked.push([startNumber, type]);
      return 0;
    };
    handleKey(
      withText('7'),
      key('Enter'),
      settings({ recordType: 'start', maxRecordsPerNumber: 1, countRecords }),
    );
    expect(asked).toEqual([[7, 'start']]);
  });

  it('does not warn without a maximum or without a count', () => {
    const noMax = settings({ countRecords: () => 5 });
    expect(effectsOfKind(handleKey(withText('7'), key('Enter'), noMax).effects, 'warn')).toEqual(
      [],
    );
    const noCount = settings({ maxRecordsPerNumber: 1 });
    expect(effectsOfKind(handleKey(withText('7'), key('Enter'), noCount).effects, 'warn')).toEqual(
      [],
    );
  });

  it('does not count records of an unknown start number', () => {
    let called = false;
    const result = handleKey(
      withText('99'),
      key('Enter'),
      settings({
        maxRecordsPerNumber: 1,
        countRecords: () => {
          called = true;
          return 9;
        },
      }),
    );
    expect(called).toBe(false);
    expect(effectsOfKind(result.effects, 'warn').map((w) => w.warning.kind)).toEqual([
      'unknown-start-number',
    ]);
  });
});

describe('Transponder_Mode (Req 17.11)', () => {
  const transponder = () => createInputState('transponder');

  function type(state: RecordingInputState, text: string, target: 'other' | 'control' = 'other') {
    let current = state;
    for (const char of text) current = handleKey(current, key(char, { target }), settings()).state;
    return current;
  }

  it('collects a character sequence, letters and digits alike', () => {
    expect(type(transponder(), 'AB12cd').text).toBe('AB12cd');
  });

  it('records the sequence terminated by Enter as the transponder code and clears it', () => {
    const result = handleKey(type(transponder(), 'AB12'), key('Enter'), settings());
    expect(result.effects).toEqual([
      { kind: 'preventDefault' },
      {
        kind: 'record',
        record: {
          type: 'finish',
          trigger: 'enter',
          transponderCode: 'AB12',
          registrationId: 'reg-1',
          unassigned: false,
        },
      },
      { kind: 'clearInput' },
    ]);
    expect(result.state).toEqual({ mode: 'transponder', text: '' });
  });

  it('records the current Record_Type', () => {
    const result = handleKey(
      type(transponder(), 'AB12'),
      key('Enter'),
      settings({ recordType: 'start' }),
    );
    expect(effectsOfKind(result.effects, 'record')[0]?.record.type).toBe('start');
  });

  it('keeps the code of an unknown transponder with an unassigned record and a warning', () => {
    const result = handleKey(type(transponder(), 'ZZ99'), key('Enter'), settings());
    expect(effectsOfKind(result.effects, 'record')[0]?.record).toEqual({
      type: 'finish',
      trigger: 'enter',
      transponderCode: 'ZZ99',
      unassigned: true,
    });
    expect(effectsOfKind(result.effects, 'warn')[0]?.warning).toEqual({
      kind: 'unknown-transponder-code',
      transponderCode: 'ZZ99',
    });
    expect(result.state.text).toBe('');
  });

  it('links a code of a registration without start number', () => {
    const result = handleKey(type(transponder(), 'NONUMBER'), key('Enter'), settings());
    expect(effectsOfKind(result.effects, 'record')[0]?.record).toMatchObject({
      registrationId: 'reg-no-number',
      unassigned: false,
    });
  });

  it('records the sequence when the reader types into the focused input', () => {
    let state = transponder();
    for (const char of 'AB12') {
      const pressed = handleKey(state, key(char, { target: 'start-number-input' }), settings());
      expect(pressed).toEqual({ state, effects: [] });
      state = setInputText(state, state.text + char);
    }
    const result = handleKey(state, key('Enter', { target: 'start-number-input' }), settings());
    expect(effectsOfKind(result.effects, 'record')[0]?.record).toMatchObject({
      transponderCode: 'AB12',
    });
  });

  it('ignores an Enter without a sequence, so a stray line end makes no record', () => {
    const state = transponder();
    const result = handleKey(state, key('Enter'), settings());
    expect(result.state).toBe(state);
    expect(result.effects).toEqual([{ kind: 'preventDefault' }]);
  });

  it('takes no whitespace into the sequence, and caps its length', () => {
    expect(type(transponder(), 'A B').text).toBe('AB');
    expect(setInputText(transponder(), ' A\tB\n').text).toBe('AB');
    expect(sanitizeInputText('transponder', 'x'.repeat(500))).toHaveLength(
      MAX_TRANSPONDER_CODE_LENGTH,
    );
  });

  it('records with the Recording_Key as unassigned and keeps a sequence in progress', () => {
    const state = type(transponder(), 'AB');
    const result = handleKey(state, key('F5'), settings());
    expect(effectsOfKind(result.effects, 'record')[0]?.record).toEqual({
      type: 'finish',
      trigger: 'recording-key',
      unassigned: true,
    });
    expect(result.state).toBe(state);
    expect(effectsOfKind(result.effects, 'clearInput')).toEqual([]);
  });

  it('types Backspace like in start-number mode', () => {
    expect(handleKey(type(transponder(), 'AB'), key('Backspace'), settings()).state.text).toBe('A');
  });

  it('clears the text when the mode changes', () => {
    const typed = withText('12');
    const switched = setInputMode(typed, 'transponder');
    expect(switched).toEqual({ mode: 'transponder', text: '' });
    expect(setInputMode(switched, 'start-number')).toEqual({ mode: 'start-number', text: '' });
    expect(setInputMode(typed, 'start-number')).toBe(typed);
  });

  it('does not type the letters of a reader that is not switched on (start-number mode)', () => {
    expect(handleKey(createInputState(), key('A'), settings()).state.text).toBe('');
  });
});

describe('held keys, composition and other targets', () => {
  it('does not record again for a held Enter, but prevents its default', () => {
    const state = withText('7');
    const result = handleKey(state, key('Enter', { repeat: true }), settings());
    expect(result.state).toBe(state);
    expect(result.effects).toEqual([{ kind: 'preventDefault' }]);
  });

  it('does not record again for a held Recording_Key, and F5 does not reload the page', () => {
    const state = createInputState();
    const result = handleKey(state, key('F5', { repeat: true }), settings());
    expect(result.state).toBe(state);
    expect(result.effects).toEqual([{ kind: 'preventDefault' }]);
  });

  it('records once for a press followed by repeats', () => {
    let state = withText('7');
    let records = 0;
    for (const repeat of [false, true, true, true]) {
      const result = handleKey(state, key('Enter', { repeat }), settings());
      records += effectsOfKind(result.effects, 'record').length;
      state = result.state;
    }
    expect(records).toBe(1);
  });

  it('ignores every key while an IME composes', () => {
    const state = withText('7');
    for (const name of ['Enter', 'F5', '1', 'Backspace', 'Process']) {
      const result = handleKey(state, key(name, { composing: true }), settings());
      expect(result).toEqual({ state, effects: [] });
    }
  });

  it('leaves Enter to another text field and to a button', () => {
    const state = withText('7');
    for (const target of ['other-field', 'control'] as const) {
      expect(handleKey(state, key('Enter', { target }), settings())).toEqual({
        state,
        effects: [],
      });
    }
  });

  it('ignores Ctrl+Enter and other shortcuts', () => {
    const state = withText('7');
    const result = handleKey(state, key('Enter', { ctrlKey: true }), settings());
    expect(result).toEqual({ state, effects: [] });
  });

  it.each(['Tab', 'ArrowLeft', 'Escape', 'Shift', 'F1', 'Home', 'Delete'])(
    'does nothing for %s',
    (name) => {
      const state = withText('7');
      expect(handleKey(state, key(name), settings())).toEqual({ state, effects: [] });
    },
  );

  it('does not change the state it is given', () => {
    const state = Object.freeze({ mode: 'start-number', text: '7' } as const);
    expect(() => handleKey(state, key('Enter'), settings())).not.toThrow();
    expect(state.text).toBe('7');
  });
});

describe('inspectInput (live checks while typing, Req 16.1, 16.2, 16.4, 16.5)', () => {
  it('is empty for an empty input', () => {
    expect(inspectInput(createInputState(), settings())).toEqual({ kind: 'empty' });
  });

  it('gives the registration, the count and the maximum state of a known number', () => {
    const inspection = inspectInput(
      withText('42'),
      settings({ maxRecordsPerNumber: 2, countRecords: () => 2 }),
    );
    expect(inspection).toMatchObject({
      kind: 'start-number',
      startNumber: 42,
      registration: { id: 'reg-42' },
      recordCount: 2,
      maxRecords: 2,
      maxReached: true,
    });
  });

  it('leaves the count open without a count function', () => {
    expect(inspectInput(withText('42'), settings())).toMatchObject({
      recordCount: undefined,
      maxReached: false,
    });
  });

  it('reports an unknown number', () => {
    expect(inspectInput(withText('55'), settings())).toEqual({
      kind: 'unknown-start-number',
      text: '55',
      startNumber: 55,
    });
  });

  it('looks up a transponder code in transponder mode', () => {
    expect(inspectInput(withText('AB12', 'transponder'), settings())).toMatchObject({
      kind: 'transponder-code',
      transponderCode: 'AB12',
      registration: { id: 'reg-1' },
    });
    expect(inspectInput(withText('NOPE', 'transponder'), settings())).toEqual({
      kind: 'transponder-code',
      transponderCode: 'NOPE',
    });
  });
});
