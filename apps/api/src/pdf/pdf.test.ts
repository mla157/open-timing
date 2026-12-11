/**
 * Unit tests for PDF generation with the built-in fonts (tasks 13.1, 13.3): characters the fonts
 * cannot encode, long text, many pages and template filling.
 */
import { Buffer } from 'node:buffer';
import {
  PDFArray,
  PDFDocument,
  PDFContentStream,
  PDFRawStream,
  StandardFonts,
  decodePDFRawStream,
} from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { ResultLine } from '../events/results-view.js';
import { formatDocumentDate, resolveLocale } from '../http/locale.js';
import { hexOf, pdfText } from '../test-helpers.js';
import {
  CERTIFICATE_PLACEHOLDERS,
  DEFAULT_CERTIFICATE_TEXT,
  MAX_PNG_PIXELS,
  assertDecodableImage,
  certificateData,
  createCertificatesPdf,
  createStartNumbersPdf,
  fillTemplate,
  pngSize,
  sniffImage,
  type CertificateData,
} from './certificate-pdf.js';
import { RESULTS_LABELS, createResultsPdf } from './results-pdf.js';
import { fitText, safeText, wrapText } from './text.js';

/** A valid 1x1 PNG. */
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const EVENT = { name: 'Zeitfahren', date: '2024-06-15', location: 'Köln' };

function line(overrides: Partial<ResultLine> = {}): ResultLine {
  const first = overrides.firstName ?? 'Anna';
  const last = overrides.lastName ?? 'Beispiel';
  return {
    registrationId: 'r1',
    rank: 1,
    ageGroupRank: 1,
    startNumber: 1,
    firstName: first,
    lastName: last,
    displayFirstName: first,
    displayLastName: last,
    displayName: `${first} ${last}`,
    ageGroupName: 'Offen',
    gender: 'female',
    status: 'ok',
    elapsedMs: 60_100,
    elapsed: '01:00,1',
    ...overrides,
  };
}

/** A result without rank and time, like DNF, DNS and DSQ. */
function withoutTime(l: ResultLine): ResultLine {
  const { rank: _rank, ageGroupRank: _groupRank, elapsed: _elapsed, elapsedMs: _ms, ...rest } = l;
  void [_rank, _groupRank, _elapsed, _ms];
  return rest;
}

async function fonts() {
  const doc = await PDFDocument.create();
  return {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
  };
}

describe('text for the standard PDF fonts', () => {
  it('keeps umlauts, ß and other WinAnsi letters, and replaces anything else with ?', async () => {
    const { regular } = await fonts();
    expect(safeText(regular, 'Jürgen Weiß-Müller Åse Çelik Ñandú')).toBe(
      'Jürgen Weiß-Müller Åse Çelik Ñandú',
    );
    // Cyrillic, CJK, Arabic, an emoji (one code point, one ?) and control characters.
    expect(safeText(regular, 'Ёжик 山田 مرحبا 😀 a\u0000b\u0007c')).toBe('???? ?? ????? ? a?b?c');
    // Line breaks and tabs become spaces; a lone surrogate does not throw.
    expect(safeText(regular, 'a\r\nb\tc')).toBe('a b c');
    expect(safeText(regular, 'x\ud800y')).toBe('x?y');
  });

  it('measures and wraps every kind of input without throwing', async () => {
    const { regular, bold } = await fonts();
    for (const text of ['', '   ', 'Ёжик 山田 😀', 'ß'.repeat(500), 'Müller '.repeat(200)]) {
      for (const font of [regular, bold]) {
        for (const l of wrapText(font, text, 20, 300)) {
          expect(font.widthOfTextAtSize(l, 20)).toBeLessThanOrEqual(300);
        }
        expect(font.widthOfTextAtSize(fitText(font, text, 10, 80), 10)).toBeLessThanOrEqual(80);
      }
    }
  });

  it('breaks a word that is wider than a line instead of running off the page', async () => {
    const { regular } = await fonts();
    const lines = wrapText(regular, 'W'.repeat(100), 20, 200);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join('')).toBe('W'.repeat(100));
  });
});

describe('certificate text', () => {
  it('lists exactly the placeholders that have a value', () => {
    const data = certificateData(EVENT, line());
    expect([...CERTIFICATE_PLACEHOLDERS].sort()).toEqual(Object.keys(data).sort());
    // Every default text only uses known placeholders.
    for (const text of Object.values(DEFAULT_CERTIFICATE_TEXT)) {
      for (const [, key] of text.matchAll(/\{(\w+)\}/g)) {
        expect(CERTIFICATE_PLACEHOLDERS).toContain(key);
      }
    }
  });

  it('replaces placeholders once and leaves unknown ones and values untouched', () => {
    const data: CertificateData = {
      ...certificateData(EVENT, line({ displayName: 'Max {rank}' })),
      rank: '7',
    };
    expect(fillTemplate('{name} on {rank} {nope} {{rank}}', data)).toBe(
      'Max {rank} on 7 {nope} {7}',
    );
    // A name cannot add lines to the certificate.
    expect(fillTemplate('{name}', { ...data, name: 'a\r\n# b' })).toBe('a # b');
  });

  it('formats the event date in the language of the document (Req 13.5)', () => {
    expect(formatDocumentDate('2024-06-15', 'de')).toBe('15. Juni 2024');
    expect(formatDocumentDate('2024-03-02', 'de-AT')).toMatch(/^2\. M\S+z 2024$/);
    expect(formatDocumentDate('2024-06-15', 'en')).toBe('June 15, 2024');
    expect(formatDocumentDate('2024-06-15', 'en-GB')).toBe('15 June 2024');
    // Languages the PDF text does not exist in get the German form, which the fonts can print.
    expect(formatDocumentDate('2024-06-15', 'ja')).toBe('15. Juni 2024');
    expect(formatDocumentDate('not a date', 'en')).toBe('not a date');
    expect(formatDocumentDate('2024-06-15', resolveLocale(undefined, 'en-GB,en;q=0.8'))).toBe(
      '15 June 2024',
    );
  });
});

describe('certificate PDFs', () => {
  const entries = (names: [string, string][]) =>
    names.map(([first, last], i) => ({
      data: certificateData(
        EVENT,
        line({
          firstName: first,
          lastName: last,
          displayFirstName: first,
          displayLastName: last,
          displayName: `${first} ${last}`,
          rank: i + 1,
        }),
      ),
    }));

  it('renders one page per participant, whatever the names contain', async () => {
    const names: [string, string][] = [
      ['Jürgen', 'Weiß-Müller'],
      ['Ёжик', '山田 😀'],
      ['A'.repeat(100), 'B'.repeat(100)],
      ['x\ud800', 'مرحبا'],
      ['   ', '\u0000\u0007'],
    ];
    const pdf = await createCertificatesPdf(
      entries(names),
      DEFAULT_CERTIFICATE_TEXT.de + '\n{unknown} # {event} ✓ ' + 'W'.repeat(300),
      undefined,
    );
    expect(Buffer.from(pdf.subarray(0, 5)).toString('latin1')).toBe('%PDF-');
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(names.length);
    const text = pdfText(Buffer.from(pdf));
    expect(text).toContain(hexOf('Jürgen Weiß-Müller'));
    expect(text).toContain(hexOf('???? ?? ?'));
  });

  it('uses the template text, headings and the logo or background image', async () => {
    const png = {
      eventId: 'e',
      mimeType: 'image/png' as const,
      data: PNG_1X1.toString('base64'),
      createdAt: 0,
    };
    for (const kind of ['logo', 'background'] as const) {
      const pdf = await createCertificatesPdf(
        entries([['Anna', 'Beispiel']]),
        '# Gut gemacht\n\n{name}: Platz {rank}',
        { ...png, kind },
      );
      expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
      const text = pdfText(Buffer.from(pdf));
      expect(text).toContain(hexOf('Gut gemacht'));
      expect(text).toContain(hexOf('Anna Beispiel: Platz 1'));
      expect(text).toContain('/Im'); // the image is drawn
    }
  });

  it('does not turn a name starting with "# " into a heading', async () => {
    const pdf = await createCertificatesPdf(entries([['# Anna', 'X']]), '{name}', undefined);
    const text = pdfText(Buffer.from(pdf));
    expect(text).toContain(hexOf('# Anna X'));
    // Body text is 20 pt, headings 40 pt.
    expect(text).toContain(' 20 Tf');
    expect(text).not.toContain(' 40 Tf');
  });

  it('draws the QR of the lookup link as rectangles in the lower right (roadmap 1.5)', async () => {
    const withQr = await createCertificatesPdf(
      [
        {
          data: certificateData(EVENT, line()),
          qr: { text: 'https://example.org/events/e1/lookup?startNumber=12' },
        },
      ],
      '{name}',
      undefined,
    );
    const withoutQr = await createCertificatesPdf(
      [{ data: certificateData(EVENT, line()) }],
      '{name}',
      undefined,
    );
    const qrBytes = Buffer.from(withQr).length;
    expect(qrBytes).toBeGreaterThan(Buffer.from(withoutQr).length);
    // Many small filled rectangles: the dark modules of the code. pdf-lib draws rectangles as
    // filled paths, so each dark module ends in `h f` (the operators are not `re`).
    const loaded = await PDFDocument.load(withQr);
    const contents = loaded.getPage(0).node.normalizedEntries().Contents;
    const array = contents instanceof PDFArray ? contents : undefined;
    const operators = (array?.asArray() ?? [])
      .map((ref) => loaded.context.lookup(ref))
      .map((stream) => {
        if (stream instanceof PDFRawStream) {
          // `Uint8Array.toString` would give a comma-separated list of the byte values.
          return Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
        }
        if (stream instanceof PDFContentStream) return stream.getContentsString();
        return '';
      })
      .join('');
    // pdf-lib draws rectangles as filled paths, so each dark module ends in `h f`:
    // the QR of a lookup link has several hundred modules.
    expect((operators.match(/\nf\n/g) ?? []).length).toBeGreaterThan(100);
    expect(loaded.getPageCount()).toBe(1);
  });

  it('prints one start-number card per registration with the number and the QR (roadmap 1.5)', async () => {
    const pdf = await createStartNumbersPdf([
      {
        startNumber: 12,
        name: 'Anna Muster',
        event: 'Zeitfahren',
        date: '15.05.2027',
        qr: 'https://example.org/events/e1/lookup?startNumber=12',
      },
      { startNumber: 13, name: 'Ben Beispiel', event: 'Zeitfahren', date: '15.05.2027' },
    ]);
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(2);
    const text = pdfText(Buffer.from(pdf));
    expect(text).toContain(hexOf('Anna Muster'));
    expect(text).toContain(hexOf('Ben Beispiel'));
    expect(text).toContain(hexOf('Zeitfahren'));
  });
});

describe('results PDF', () => {
  it('repeats the header and continues on new pages', async () => {
    const lines = Array.from({ length: 150 }, (_, i) =>
      line({ registrationId: `r${i}`, rank: i + 1, startNumber: i + 1, displayName: `Name ${i}` }),
    );
    const pdf = await createResultsPdf(EVENT, lines, RESULTS_LABELS.de);
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(4);
    const text = pdfText(Buffer.from(pdf));
    // The title row of the table appears on each page.
    expect(text.split(hexOf('Altersklasse')).length - 1).toBe(4);
    expect(text).toContain(hexOf('Name 149'));
    expect(text).toContain(hexOf('01:00,1'));
  });

  it('prints special characters, long names and status entries without failing', async () => {
    const lines = [
      line({ displayName: 'Jürgen Weiß-Müller' }),
      line({ displayName: 'Ёжик 山田 😀 ' + 'W'.repeat(200), ageGroupName: 'Ä'.repeat(100) }),
      withoutTime(line({ status: 'DNF' })),
    ];
    const pdf = await createResultsPdf(
      { name: 'Größe ✓ \ud800 ' + 'Z'.repeat(300), date: '15. Juni 2024', location: '山田' },
      lines,
      RESULTS_LABELS.en,
    );
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
    const text = pdfText(Buffer.from(pdf));
    expect(text).toContain(hexOf('Jürgen Weiß-Müller'));
    expect(text).toContain(hexOf('DNF'));
  });
});

describe('template images', () => {
  it('recognizes PNG and JPEG by their first bytes only', () => {
    expect(sniffImage(PNG_1X1)).toBe('image/png');
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeUndefined();
    expect(sniffImage(Buffer.from('GIF89a'))).toBeUndefined();
    expect(sniffImage(Buffer.alloc(0))).toBeUndefined();
  });

  it('reads a small JPEG although Node keeps it at an offset of its shared buffer pool', async () => {
    const raw = Buffer.from(
      '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=',
      'base64',
    );
    // A view into a larger buffer, like the pooled buffers Node hands out for small data.
    const jpeg = Buffer.concat([Buffer.alloc(8), raw]).subarray(8);
    expect(sniffImage(jpeg)).toBe('image/jpeg');
    expect(jpeg.byteOffset).toBeGreaterThan(0);
    await expect(assertDecodableImage('image/jpeg', jpeg)).resolves.toBeUndefined();
    const pdf = await createCertificatesPdf([{ data: certificateData(EVENT, line()) }], '{name}', {
      eventId: 'e',
      kind: 'logo',
      mimeType: 'image/jpeg',
      data: jpeg.toString('base64'),
      createdAt: 0,
    });
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
  });

  it('reads the PNG size from the header and rejects images that would decode to too many pixels', async () => {
    expect(pngSize(PNG_1X1)).toEqual({ width: 1, height: 1 });
    expect(pngSize(PNG_1X1.subarray(0, 20))).toBeUndefined();
    await expect(assertDecodableImage('image/png', PNG_1X1)).resolves.toBeUndefined();

    const claim = (width: number, height: number): Buffer => {
      const copy = Buffer.from(PNG_1X1);
      copy.writeUInt32BE(width, 16);
      copy.writeUInt32BE(height, 20);
      return copy;
    };
    // Only the header is large; rejected before anything is allocated.
    await expect(assertDecodableImage('image/png', claim(100_000, 100_000))).rejects.toThrow();
    await expect(assertDecodableImage('image/png', claim(0, 10))).rejects.toThrow();
    await expect(assertDecodableImage('image/png', claim(1, 0))).rejects.toThrow();
    const side = Math.floor(Math.sqrt(MAX_PNG_PIXELS));
    await expect(assertDecodableImage('image/png', claim(side + 1, side + 1))).rejects.toThrow();
  });
});
