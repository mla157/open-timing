import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../api/errors';
import { createTranslate } from '../../../i18n/translate';
import { fromLocalInputValue, toLocalInputValue } from './datetime';
import { describeFieldMessage, serverProblems, summaryItems } from './field-errors';
import { msToSecondsText, parseDecimal, parseWholeNumber } from './numbers';

describe('datetime-local values', () => {
  it('round-trips a local time with and without seconds', () => {
    const ms = new Date(2027, 4, 12, 9, 30, 15).getTime();
    expect(toLocalInputValue(ms)).toBe('2027-05-12T09:30');
    expect(toLocalInputValue(ms, true)).toBe('2027-05-12T09:30:15');
    expect(fromLocalInputValue('2027-05-12T09:30:15')).toBe(ms);
    expect(fromLocalInputValue('2027-05-12T09:30')).toBe(new Date(2027, 4, 12, 9, 30).getTime());
  });

  it('rejects empty, malformed and impossible values', () => {
    expect(fromLocalInputValue('')).toBeUndefined();
    expect(fromLocalInputValue('12.05.2027 09:30')).toBeUndefined();
    expect(fromLocalInputValue('2027-02-31T10:00')).toBeUndefined();
  });
});

describe('numbers typed into fields', () => {
  it('reads whole numbers only', () => {
    expect(parseWholeNumber(' 42 ')).toBe(42);
    expect(parseWholeNumber('0')).toBe(0);
    for (const bad of ['', '-1', '1.5', '1e3', 'abc', '1 000', '1234567890123456']) {
      expect(parseWholeNumber(bad), bad).toBeUndefined();
    }
  });

  it('reads seconds with a point or a comma and at most three decimals', () => {
    expect(parseDecimal('30')).toBe(30);
    expect(parseDecimal('0,5')).toBe(0.5);
    expect(parseDecimal('0.001')).toBe(0.001);
    expect(parseDecimal('0.0001')).toBeUndefined();
    expect(parseDecimal('-1')).toBeUndefined();
    expect(msToSecondsText(30000)).toBe('30');
    expect(msToSecondsText(500)).toBe('0.5');
  });
});

describe('words for server validation messages', () => {
  const t = createTranslate('de');
  it.each([
    ["must have required property 'x'", 'Bitte füllen Sie dieses Feld aus.'],
    ['must NOT have fewer than 1 characters', 'Bitte füllen Sie dieses Feld aus.'],
    ['must NOT have fewer than 10 characters', 'Bitte geben Sie mindestens 10 Zeichen ein.'],
    ['must NOT have more than 100 characters', 'Bitte geben Sie höchstens 100 Zeichen ein.'],
    ['must match format "date"', 'Bitte geben Sie ein gültiges Datum an.'],
    ['must match format "email"', 'Bitte geben Sie eine gültige E-Mail-Adresse an.'],
    ['must be >= 1', 'Der Wert muss mindestens 1 sein.'],
    ['must be integer', 'Bitte geben Sie eine ganze Zahl an.'],
    ['must not be greater than maxValue', 'Das Minimum darf nicht größer sein als das Maximum.'],
    ['something the server invented', 'Bitte prüfen Sie diese Eingabe.'],
  ])('%s', (message, expected) => {
    expect(describeFieldMessage(t, message)).toBe(expected);
  });

  it('words a validation error per field and a conflict with the text of its code', () => {
    const validation = new ApiError(400, 'validation_error', 'x', [
      { field: 'birthDate', message: 'must match format "date"' },
      { field: 'firstName', message: 'must NOT have fewer than 1 characters' },
    ]);
    expect(serverProblems(t, validation)).toEqual({
      fields: {
        birthDate: 'Bitte geben Sie ein gültiges Datum an.',
        firstName: 'Bitte füllen Sie dieses Feld aus.',
      },
      general: [],
    });
    const conflict = new ApiError(409, 'transponder_in_use', 'English text', [
      { field: 'transponderCode', message: 'English text' },
    ]);
    expect(serverProblems(t, conflict).fields).toEqual({
      transponderCode: 'Dieser Transponder-Code ist bereits vergeben.',
    });
  });

  it('puts errors without a field, such as a lost connection, into the general messages', () => {
    const offline = new ApiError(0, 'network_error', 'x');
    expect(serverProblems(t, offline)).toEqual({
      fields: {},
      general: ['Der Server ist nicht erreichbar. Bitte prüfen Sie die Netzwerkverbindung.'],
    });
  });

  it('builds the error summary: labelled inputs link to their control, the rest is plain text', () => {
    const items = summaryItems(
      { name: 'Pflichtfeld', unknown: 'Rätselhaft' },
      { name: 'Name' },
      (field) => `form-${field}`,
      ['Allgemein'],
    );
    expect(items).toEqual([
      { targetId: 'form-name', message: 'Name: Pflichtfeld' },
      { message: 'Allgemein' },
      { message: 'Rätselhaft' },
    ]);
  });
});
