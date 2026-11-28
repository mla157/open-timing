/** Text helpers for the built-in PDF fonts (WinAnsi: Latin letters, no CJK or Cyrillic). */
import type { PDFFont } from 'pdf-lib';

const supportedCache = new WeakMap<PDFFont, Set<number>>();

/** Replaces control characters and characters the font cannot encode with `?`. */
export function safeText(font: PDFFont, text: string): string {
  let supported = supportedCache.get(font);
  if (supported === undefined) {
    supported = new Set(font.getCharacterSet());
    supportedCache.set(font, supported);
  }
  const known = supported;
  return Array.from(text.replace(/[\r\n\t]+/g, ' '))
    .map((ch) => (known.has(ch.codePointAt(0) ?? -1) ? ch : '?'))
    .join('');
}

/** Shortens `text` with an ellipsis until it fits `maxWidth`. */
export function fitText(font: PDFFont, text: string, size: number, maxWidth: number): string {
  const clean = safeText(font, text);
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) return clean;
  const chars = Array.from(clean);
  while (chars.length > 1 && font.widthOfTextAtSize(chars.join('') + '...', size) > maxWidth) {
    chars.pop();
  }
  return chars.join('') + '...';
}

/** Splits a word wider than `maxWidth` into pieces that fit; other words stay whole. */
function breakWord(font: PDFFont, word: string, size: number, maxWidth: number): string[] {
  if (font.widthOfTextAtSize(word, size) <= maxWidth) return [word];
  const pieces: string[] = [];
  let current = '';
  for (const ch of Array.from(word)) {
    if (current !== '' && font.widthOfTextAtSize(current + ch, size) > maxWidth) {
      pieces.push(current);
      current = ch;
    } else {
      current += ch;
    }
  }
  if (current !== '') pieces.push(current);
  return pieces;
}

/**
 * Splits `text` into lines no wider than `maxWidth`, breaking at spaces where possible and inside
 * words that are wider than a line on their own.
 */
export function wrapText(font: PDFFont, text: string, size: number, maxWidth: number): string[] {
  const words = safeText(font, text)
    .split(' ')
    .filter((w) => w !== '')
    .flatMap((w) => breakWord(font, w, size, maxWidth));
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current === '' ? word : `${current} ${word}`;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth || current === '') {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current !== '') lines.push(current);
  return lines;
}
