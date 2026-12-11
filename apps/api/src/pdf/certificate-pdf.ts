/**
 * Certificate (Urkunde) PDFs (Req 9.2, 9.4, 9.5, 9.8). One A4 page per participant, landscape or
 * portrait (roadmap 3.4), rendered from the organizer's text template, optionally over a
 * background image or below a logo.
 */
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import { Buffer } from 'node:buffer';
import type { CertificateLayout, Event } from '@open-timing/shared';
import { qrMatrix, type QrMatrix } from '@open-timing/domain';
import type { CertificateImageRow } from '../db/repositories.js';
import type { ResultLine } from '../events/results-view.js';
import { wrapText } from './text.js';

/** A4 in points (72 per inch), per orientation. */
const PAGE_SIZE: Record<CertificateLayout, readonly [number, number]> = {
  landscape: [841.89, 595.28],
  portrait: [595.28, 841.89],
};
const MARGIN = 60;
const MAX_LOGO = { width: 220, height: 110 };
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_TEMPLATE_LENGTH = 2000;

/** Placeholders usable in the certificate text (Req 9.5). */
export const CERTIFICATE_PLACEHOLDERS = [
  'firstName',
  'lastName',
  'name',
  'event',
  'date',
  'location',
  'rank',
  'ageGroup',
  'ageGroupRank',
  'time',
] as const;

/**
 * Default texts. A line starting with `# ` is a heading. Used when the organizer configured no
 * text; German is the fallback language.
 */
export const DEFAULT_CERTIFICATE_TEXT = {
  de: [
    '# Urkunde',
    '',
    '{name}',
    '',
    'hat an {event} am {date} in {location} teilgenommen.',
    '',
    'Gesamtplatz: {rank}',
    'Altersklasse: {ageGroup} (Platz {ageGroupRank})',
    'Zeit: {time}',
  ].join('\n'),
  en: [
    '# Certificate',
    '',
    '{name}',
    '',
    'took part in {event} on {date} in {location}.',
    '',
    'Overall rank: {rank}',
    'Age group: {ageGroup} (rank {ageGroupRank})',
    'Time: {time}',
  ].join('\n'),
} as const;

export interface CertificateData {
  firstName: string;
  lastName: string;
  name: string;
  event: string;
  date: string;
  location: string;
  rank: string;
  ageGroup: string;
  ageGroupRank: string;
  time: string;
}

/** Placeholder values from the name parts as displayed (abbreviated when the event says so). */
export function certificateData(
  event: Pick<Event, 'name' | 'date' | 'location'>,
  line: ResultLine,
): CertificateData {
  return {
    firstName: line.displayFirstName,
    lastName: line.displayLastName,
    name: line.displayName,
    event: event.name,
    date: event.date,
    location: event.location,
    rank: line.rank === undefined ? '-' : String(line.rank),
    ageGroup: line.ageGroupName ?? '-',
    ageGroupRank: line.ageGroupRank === undefined ? '-' : String(line.ageGroupRank),
    time: line.elapsed ?? '-',
  };
}

/**
 * Single-pass replacement: placeholder values are never searched for further placeholders.
 * Values are free text (names), so line breaks in them become spaces and cannot add lines.
 */
export function fillTemplate(template: string, data: CertificateData): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(data, key)
      ? data[key as keyof CertificateData].replace(/[\r\n]+/g, ' ')
      : match,
  );
}

/** A heading is a template line starting with `# `; decided before values are inserted. */
function templateRows(
  template: string,
  data: CertificateData,
): { text: string; heading: boolean }[] {
  return template.split(/\r?\n/).map((raw) => {
    const heading = raw.startsWith('# ');
    return { text: fillTemplate(heading ? raw.slice(2) : raw, data), heading };
  });
}

/** The kind of image from its first bytes, or undefined when it is neither PNG nor JPEG. */
export function sniffImage(bytes: Uint8Array): 'image/png' | 'image/jpeg' | undefined {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((b, i) => bytes[i] === b)) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  return undefined;
}

/**
 * pdf-lib reads JPEGs through `new DataView(bytes.buffer)`, which ignores the offset of a Node
 * `Buffer` inside its shared pool (every Buffer under 4 KiB, among others). A copy owns its
 * `ArrayBuffer`, so a small logo is read from its first byte.
 */
const ownBytes = (bytes: Uint8Array): Uint8Array => new Uint8Array(bytes);

async function embedImage(doc: PDFDocument, image: CertificateImageRow): Promise<PDFImage> {
  const bytes = ownBytes(Buffer.from(image.data, 'base64'));
  return image.mimeType === 'image/png' ? doc.embedPng(bytes) : doc.embedJpg(bytes);
}

/** Largest PNG accepted, in pixels (A4 at 300 dpi is about 8.7 million). */
export const MAX_PNG_PIXELS = 9_000_000;

/** Width and height from the PNG header (IHDR), without decoding; undefined when malformed. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  if (bytes.length < 24 || Buffer.from(bytes.subarray(12, 16)).toString('latin1') !== 'IHDR') {
    return undefined;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/**
 * Throws when the bytes are not a decodable PNG or JPEG. Embedding a PNG decodes it to
 * width x height pixels in memory, so the header is checked first: a few kilobytes can claim
 * gigapixels. JPEGs are embedded as they are, without decoding.
 */
export async function assertDecodableImage(
  mimeType: 'image/png' | 'image/jpeg',
  bytes: Uint8Array,
): Promise<void> {
  if (mimeType === 'image/png') {
    const size = pngSize(bytes);
    if (
      size === undefined ||
      size.width === 0 ||
      size.height === 0 ||
      size.width * size.height > MAX_PNG_PIXELS
    ) {
      throw new Error('PNG header missing or image too large');
    }
  }
  const doc = await PDFDocument.create();
  if (mimeType === 'image/png') await doc.embedPng(ownBytes(bytes));
  else await doc.embedJpg(ownBytes(bytes));
}

export interface CertificateEntry {
  data: CertificateData;
  /**
   * A QR code below the text (roadmap 1.5): usually the public lookup link of the participant,
   * so a phone at the notice board can open the result. Without it no code is drawn.
   */
  qr?: { text: string } | undefined;
}

/**
 * Start-number cards (roadmap 1.5): one page per registration with the number in large type,
 * the name and a QR that opens the participant lookup. For the printed envelopes or the notice
 * board at the venue.
 */
export interface StartNumberCard {
  /** The number in large type; missing for a registration without one (it gets no page). */
  startNumber: number;
  name: string;
  event: string;
  date: string;
  /** The public lookup link; without it no QR is drawn. */
  qr?: string;
}

export async function createStartNumbersPdf(
  cards: readonly StartNumberCard[],
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const card of cards) {
    const page = doc.addPage([...PAGE_SIZE.portrait]);
    const { height: pageHeight } = page.getSize();
    page.drawText(card.event, {
      x: MARGIN,
      y: pageHeight - MARGIN,
      size: 20,
      font,
      color: rgb(0.1, 0.1, 0.1),
    });
    page.drawText(card.date, {
      x: MARGIN,
      y: pageHeight - MARGIN - 26,
      size: 14,
      font,
      color: rgb(0.35, 0.35, 0.35),
    });
    page.drawText(String(card.startNumber), {
      x: MARGIN,
      y: pageHeight / 2 - 90,
      size: 160,
      font: bold,
      color: rgb(0.1, 0.1, 0.1),
    });
    page.drawText(card.name, {
      x: MARGIN,
      y: pageHeight / 2 - 140,
      size: 28,
      font,
      color: rgb(0.1, 0.1, 0.1),
    });
    if (card.qr !== undefined) drawQr(page, qrMatrix(card.qr));
  }
  return doc.save();
}

/** Side length of one QR module in points and the quiet zone around the code, in modules. */
const QR_MODULE_PT = 2.4;
const QR_QUIET_MODULES = 2;

/** Draws the QR code into the bottom right corner, above the page margin. */
export function drawQr(page: PDFPage, matrix: QrMatrix): void {
  const { width: pageWidth } = page.getSize();
  const side = (matrix.size + 2 * QR_QUIET_MODULES) * QR_MODULE_PT;
  const originX = pageWidth - MARGIN - side;
  const originY = MARGIN / 2;
  const dark = rgb(0.1, 0.1, 0.1);
  // One rectangle per row run instead of one per module keeps large codes fast.
  for (let row = 0; row < matrix.size; row++) {
    let column = 0;
    while (column < matrix.size) {
      if (!matrix.isDark(row, column)) {
        column++;
        continue;
      }
      let run = 1;
      while (column + run < matrix.size && matrix.isDark(row, column + run)) run++;
      page.drawRectangle({
        x: originX + (QR_QUIET_MODULES + column) * QR_MODULE_PT,
        y: originY + side - (QR_QUIET_MODULES + row + 1) * QR_MODULE_PT,
        width: run * QR_MODULE_PT,
        height: QR_MODULE_PT,
        color: dark,
      });
      column += run;
    }
  }
}

export async function createCertificatesPdf(
  entries: readonly CertificateEntry[],
  template: string,
  image: CertificateImageRow | undefined,
  layout: CertificateLayout = 'landscape',
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const embedded = image === undefined ? undefined : await embedImage(doc, image);
  for (const entry of entries) {
    const page = doc.addPage([...PAGE_SIZE[layout]]);
    if (embedded !== undefined && image !== undefined) drawImage(page, embedded, image.kind);
    drawText(page, font, bold, templateRows(template, entry.data), image?.kind === 'logo');
    if (entry.qr !== undefined) drawQr(page, qrMatrix(entry.qr.text));
  }
  return doc.save();
}

function drawImage(page: PDFPage, image: PDFImage, kind: 'logo' | 'background'): void {
  const { width: pageWidth, height: pageHeight } = page.getSize();
  if (kind === 'background') {
    page.drawImage(image, { x: 0, y: 0, width: pageWidth, height: pageHeight });
    return;
  }
  const scale = Math.min(MAX_LOGO.width / image.width, MAX_LOGO.height / image.height, 1);
  const width = image.width * scale;
  const height = image.height * scale;
  page.drawImage(image, {
    x: (pageWidth - width) / 2,
    y: pageHeight - MARGIN / 2 - height,
    width,
    height,
  });
}

function drawText(
  page: PDFPage,
  font: PDFFont,
  bold: PDFFont,
  lines: readonly { text: string; heading: boolean }[],
  hasLogo: boolean,
): void {
  const { width: pageWidth, height: pageHeight } = page.getSize();
  const maxWidth = pageWidth - 2 * MARGIN;
  const rows: { text: string; font: PDFFont; size: number; gap: number }[] = [];
  for (const { text: content, heading } of lines) {
    const f = heading ? bold : font;
    const size = heading ? 40 : 20;
    if (content.trim() === '') {
      rows.push({ text: '', font: f, size, gap: 14 });
      continue;
    }
    for (const wrapped of wrapText(f, content, size, maxWidth)) {
      rows.push({ text: wrapped, font: f, size, gap: size * 1.35 });
    }
  }
  const total = rows.reduce((sum, r) => sum + r.gap, 0);
  const top = hasLogo ? pageHeight - MARGIN / 2 - MAX_LOGO.height - 20 : pageHeight - MARGIN;
  const available = top - MARGIN;
  let y = top - Math.max(0, (available - total) / 2);
  for (const row of rows) {
    y -= row.gap;
    if (row.text === '') continue;
    const width = row.font.widthOfTextAtSize(row.text, row.size);
    page.drawText(row.text, {
      x: (pageWidth - width) / 2,
      y,
      size: row.size,
      font: row.font,
      color: rgb(0.1, 0.1, 0.1),
    });
  }
}
