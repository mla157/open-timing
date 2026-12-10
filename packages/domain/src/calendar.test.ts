import { describe, expect, it } from 'vitest';
import { escapeIcsText, eventCalendar, foldIcsLine } from './calendar.js';

const NOW = Date.UTC(2024, 0, 2, 3, 4, 5);
const event = {
  id: 'e1',
  name: 'Zeitfahren',
  date: '2024-06-15',
  location: 'Testhausen',
};

describe('eventCalendar', () => {
  it('writes an all-day event with CRLF line endings', () => {
    const ics = eventCalendar(event, NOW);
    expect(ics.split('\r\n')).toEqual(
      expect.arrayContaining([
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'BEGIN:VEVENT',
        'UID:event-e1@open-timing',
        'DTSTAMP:20240102T030405Z',
        'DTSTART;VALUE=DATE:20240615',
        'DTEND;VALUE=DATE:20240616',
        'SUMMARY:Zeitfahren',
        'LOCATION:Testhausen',
        'END:VEVENT',
        'END:VCALENDAR',
      ]),
    );
    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });

  it('rolls the end date over month and year boundaries', () => {
    expect(eventCalendar({ ...event, date: '2024-12-31' }, NOW)).toContain(
      'DTEND;VALUE=DATE:20250101',
    );
  });

  it('leaves out an empty location and writes the description escaped', () => {
    const ics = eventCalendar(
      { ...event, location: '', description: 'Anmeldung: https://x.example/a,b;c' },
      NOW,
    );
    expect(ics).not.toContain('LOCATION:');
    expect(ics).toContain('DESCRIPTION:Anmeldung: https://x.example/a\\,b\\;c');
  });

  it('rejects an invalid date', () => {
    expect(() => eventCalendar({ ...event, date: '2024-02-31' }, NOW)).toThrow(
      /Invalid event date/,
    );
  });
});

describe('escapeIcsText', () => {
  it('escapes backslashes, separators and newlines', () => {
    expect(escapeIcsText('a\\b;c,d\ne')).toBe('a\\\\b\\;c\\,d\\ne');
  });
});

describe('foldIcsLine', () => {
  it('keeps short lines as they are', () => {
    expect(foldIcsLine('SUMMARY:kurz')).toBe('SUMMARY:kurz');
  });

  it('folds at 75 octets with a leading space on continuation lines', () => {
    const folded = foldIcsLine(`SUMMARY:${'x'.repeat(100)}`);
    const lines = folded.split('\r\n');
    expect(lines[0]).toHaveLength(75);
    expect(lines[1]?.startsWith(' ')).toBe(true);
    expect(lines.join('').replace(' ', '')).toBe(`SUMMARY:${'x'.repeat(100)}`);
  });

  it('counts multi-byte characters by their octets', () => {
    // Every "ü" is two octets, so fewer characters fit into one line.
    const lines = foldIcsLine(`SUMMARY:${'ü'.repeat(50)}`).split('\r\n');
    expect(lines[0]?.length).toBeLessThan(75);
    const octets = [...(lines[0] ?? '')].reduce(
      (sum, char) => sum + ((char.codePointAt(0) ?? 0) <= 0x7f ? 1 : 2),
      0,
    );
    expect(octets).toBeLessThanOrEqual(75);
  });
});
