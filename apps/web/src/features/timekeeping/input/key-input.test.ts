import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RECORDING_KEY,
  classifyKeyTarget,
  isValidRecordingKey,
  resolveRecordingKey,
  toKeyInput,
  type KeyTarget,
} from './key-input';

describe('toKeyInput', () => {
  it('maps a plain event, with defaults for the members that are missing', () => {
    expect(toKeyInput({ key: 'F5' })).toEqual({
      key: 'F5',
      repeat: false,
      composing: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      target: 'other',
    });
  });

  it('copies repeat and the modifiers', () => {
    expect(
      toKeyInput({ key: 'Enter', repeat: true, ctrlKey: true, altKey: true, metaKey: true }),
    ).toMatchObject({ repeat: true, ctrlKey: true, altKey: true, metaKey: true });
  });

  it('detects IME composition by isComposing, key Process and key code 229', () => {
    expect(toKeyInput({ key: 'a', isComposing: true }).composing).toBe(true);
    expect(toKeyInput({ key: 'Process' }).composing).toBe(true);
    expect(toKeyInput({ key: 'Unidentified', keyCode: 229 }).composing).toBe(true);
    expect(toKeyInput({ key: 'a', isComposing: false, keyCode: 65 }).composing).toBe(false);
  });

  it('classifies the target with the given function', () => {
    const seen: unknown[] = [];
    const target = {};
    const input = toKeyInput({ key: 'a', target }, (t) => {
      seen.push(t);
      return 'control';
    });
    expect(seen).toEqual([target]);
    expect(input.target).toBe('control');
  });

  it('accepts a real KeyboardEvent', () => {
    const event = new KeyboardEvent('keydown', {
      key: 'F5',
      repeat: true,
      ctrlKey: true,
      isComposing: false,
    });
    expect(toKeyInput(event)).toMatchObject({ key: 'F5', repeat: true, ctrlKey: true });
  });
});

describe('classifyKeyTarget', () => {
  const none = () => false;

  it('recognizes the start number input of the view', () => {
    const input = document.createElement('input');
    expect(classifyKeyTarget(input, (t) => t === input)).toBe('start-number-input');
    expect(classifyKeyTarget(input, none)).toBe('other-field');
  });

  const cases: [string, keyof HTMLElementTagNameMap, Record<string, string>, KeyTarget][] = [
    ['text input', 'input', { type: 'text' }, 'other-field'],
    ['input without type', 'input', {}, 'other-field'],
    ['textarea', 'textarea', {}, 'other-field'],
    ['select', 'select', {}, 'other-field'],
    ['checkbox', 'input', { type: 'checkbox' }, 'control'],
    ['submit input', 'input', { type: 'submit' }, 'control'],
    ['button', 'button', {}, 'control'],
    ['link', 'a', {}, 'control'],
    ['div', 'div', {}, 'other'],
    ['body', 'body', {}, 'other'],
  ];
  it.each(cases)('%s', (_name, tag, props, expected) => {
    const element = Object.assign(document.createElement(tag), props);
    expect(classifyKeyTarget(element, none)).toBe(expected);
  });

  it('treats elements with a button role as controls', () => {
    const div = document.createElement('div');
    div.setAttribute('role', 'button');
    expect(classifyKeyTarget(div, none)).toBe('control');
  });

  it('works with plain objects and without a target', () => {
    expect(classifyKeyTarget({ tagName: 'BUTTON' }, none)).toBe('control');
    expect(classifyKeyTarget({ isContentEditable: true }, none)).toBe('other-field');
    expect(classifyKeyTarget(null, none)).toBe('other');
    expect(classifyKeyTarget(undefined, none)).toBe('other');
    expect(classifyKeyTarget('x', none)).toBe('other');
  });
});

describe('Recording_Key configuration (Req 17.7)', () => {
  it('is F5 by default (Req 17.4)', () => {
    expect(DEFAULT_RECORDING_KEY).toBe('F5');
    expect(resolveRecordingKey(undefined)).toBe('F5');
    expect(resolveRecordingKey(null)).toBe('F5');
  });

  it.each(['F5', 'F8', 'F12', 'PageDown', 'ArrowRight', 'MediaPlayPause', 'AudioVolumeUp'])(
    'accepts %s',
    (name) => {
      expect(isValidRecordingKey(name)).toBe(true);
      expect(resolveRecordingKey(name)).toBe(name);
    },
  );

  it.each(['', '5', 'a', ' ', 'Enter', 'Tab', 'Escape', 'Backspace', 'Shift', 'Control', 'Dead'])(
    'rejects %j and falls back to F5',
    (name) => {
      expect(isValidRecordingKey(name)).toBe(false);
      expect(resolveRecordingKey(name)).toBe('F5');
    },
  );
});
