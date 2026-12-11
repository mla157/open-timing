/**
 * Excel (.xlsx) adapters for the registration import and the exports (roadmap 3.4).
 *
 * The import reuses the CSV rules: the first sheet is read as text rows and written back as CSV
 * text, which the existing registration parser validates (headers, row errors, mapping). All
 * exported cells are text, so dates and times keep their documented format.
 */
import { readSheet } from 'read-excel-file/node';
import writeXlsxFile, { type Row } from 'write-excel-file/node';
import { badRequest } from './http/errors.js';

export const XLSX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export type ExcelRows = readonly (readonly string[])[];

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  // A date cell (Excel stores dates as numbers with a format) becomes the ISO calendar date.
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value);
}

/**
 * Bounds for uploaded workbooks. The route's body limit bounds the compressed
 * upload; a zip entry can expand far beyond it (a few KiB of repeated text
 * become megabytes of sheet XML), so the expanded size is checked from the
 * zip central directory before anything is decompressed, and single cells are
 * capped because registration fields are short text.
 */
export const MAX_XLSX_EXPANDED_BYTES = 25 * 1024 * 1024;
export const MAX_XLSX_CELL_LENGTH = 10_000;
const MAX_XLSX_ENTRIES = 10_000;

/**
 * Rejects a workbook whose zip entries expand past the cap, reading only the
 * central directory (no decompression). A file whose directory cannot be
 * parsed is left to the sheet reader, which reports it as malformed; zip64
 * size fields are rejected outright — a workbook within the upload limit
 * never needs them, and they would hide the real sizes from this check.
 */
function assertExpandedSize(bytes: Buffer): void {
  const tooLarge = (): never => {
    throw badRequest(
      'invalid_xlsx',
      'The Excel file expands to too much data. Send a smaller file.',
    );
  };
  let eocd = -1;
  const earliest = Math.max(0, bytes.length - 22 - 0xffff);
  for (let i = bytes.length - 22; i >= earliest; i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) return;
  const entries = bytes.readUInt16LE(eocd + 10);
  const directoryOffset = bytes.readUInt32LE(eocd + 16);
  if (entries === 0xffff || directoryOffset === 0xffffffff) tooLarge();
  if (entries > MAX_XLSX_ENTRIES) tooLarge();
  let total = 0;
  let pos = directoryOffset;
  for (let n = 0; n < entries; n++) {
    if (pos + 46 > bytes.length || bytes.readUInt32LE(pos) !== 0x02014b50) return;
    const uncompressedSize = bytes.readUInt32LE(pos + 24);
    if (uncompressedSize === 0xffffffff) tooLarge();
    total += uncompressedSize;
    if (total > MAX_XLSX_EXPANDED_BYTES) tooLarge();
    pos +=
      46 +
      bytes.readUInt16LE(pos + 28) +
      bytes.readUInt16LE(pos + 30) +
      bytes.readUInt16LE(pos + 32);
  }
}

/** Rows of the first sheet as text; empty cells are '' and every row has its own length. */
export async function readExcelRows(bytes: Buffer): Promise<string[][]> {
  assertExpandedSize(bytes);
  const rows = await readSheet(bytes).catch(() => {
    throw badRequest('invalid_xlsx', 'The Excel file could not be read.');
  });
  return rows.map((row) =>
    row.map((cell) => {
      const text = cellText(cell);
      if (text.length > MAX_XLSX_CELL_LENGTH) {
        throw badRequest('invalid_xlsx', 'The Excel file contains a cell that is too large.');
      }
      return text;
    }),
  );
}

/** One CSV field, quoted like RFC 4180 (the domain parser reads it back). */
function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** The rows as CSV text, so one parser and one set of row errors serve both formats. */
export function rowsToCsv(rows: ExcelRows): string {
  return rows.map((row) => row.map(csvField).join(',')).join('\r\n') + '\r\n';
}

/** One sheet with text cells; empty strings stay empty cells. */
export function writeExcelRows(rows: ExcelRows): Promise<Buffer> {
  const data: Row[] = rows.map((row) =>
    row.map((cell) => (cell === '' ? null : { value: cell, type: String })),
  );
  return writeXlsxFile(data).toBuffer();
}
