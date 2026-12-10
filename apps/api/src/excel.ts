/**
 * Excel (.xlsx) adapters for the registration import and the exports (roadmap 3.4).
 *
 * The import reuses the CSV rules: the first sheet is read as text rows and written back as CSV
 * text, which the existing registration parser validates (headers, row errors, mapping). All
 * exported cells are text, so dates and times keep their documented format.
 */
import { readSheet } from 'read-excel-file/node';
import writeXlsxFile, { type Row } from 'write-excel-file/node';

export const XLSX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export type ExcelRows = readonly (readonly string[])[];

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  // A date cell (Excel stores dates as numbers with a format) becomes the ISO calendar date.
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value);
}

/** Rows of the first sheet as text; empty cells are '' and every row has its own length. */
export async function readExcelRows(bytes: Buffer): Promise<string[][]> {
  const rows = await readSheet(bytes);
  return rows.map((row) => row.map(cellText));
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
