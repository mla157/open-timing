/**
 * QR codes (roadmap 1.5): a certificate or start-number card carries a QR that opens the public
 * participant lookup. Pure: the text in, a module matrix out; drawing is the PDF's job.
 */
import qrcode from 'qrcode-generator';

export type QrErrorCorrection = 'L' | 'M' | 'Q' | 'H';

export interface QrMatrix {
  /** Modules per side, including the quiet zone is not counted (the caller draws it). */
  readonly size: number;
  /** `true` for a dark module. Rows first: `isDark(row, column)`. */
  isDark(row: number, column: number): boolean;
}

/**
 * The QR code of `text`.Throws `QrDataError` when the text does not fit into any supported
 * version at `level` (a URL is far below that limit, so callers may treat it as a bug).
 */
export function qrMatrix(text: string, level: QrErrorCorrection = 'M'): QrMatrix {
  const qr = qrcode(0, level);
  try {
    qr.addData(text);
    qr.make();
  } catch (error) {
    throw new QrDataError(
      error instanceof Error
        ? `The text does not fit into a QR code: ${error.message}`
        : 'The text does not fit into a QR code.',
    );
  }
  return { size: qr.getModuleCount(), isDark: (row, column) => qr.isDark(row, column) };
}

export class QrDataError extends Error {
  override readonly name = 'QrDataError';
}

/** Draws nothing, but reports the rectangles of the dark modules: for tests and simple renderers. */
export function qrModules(matrix: QrMatrix): readonly (readonly [number, number])[] {
  const modules: [number, number][] = [];
  for (let row = 0; row < matrix.size; row++) {
    for (let column = 0; column < matrix.size; column++) {
      if (matrix.isDark(row, column)) modules.push([row, column]);
    }
  }
  return modules;
}
