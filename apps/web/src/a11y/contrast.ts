import { parseCssFile, tokensOf } from './css-source';

/** The colour tokens of `styles/theme.css` for the normal display and for outdoor mode. */
const rules = parseCssFile('styles/theme.css');
export const LIGHT_TOKENS = tokensOf(rules, ':root');
export const OUTDOOR_TOKENS = {
  ...LIGHT_TOKENS,
  ...tokensOf(rules, "html[data-outdoor='true']"),
};

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance of WCAG 2.1 for a `#rrggbb` colour. */
export function luminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (match === null) throw new Error(`not a #rrggbb colour: ${hex}`);
  const n = parseInt(match[1] ?? '', 16);
  return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** Contrast ratio of two `#rrggbb` colours (WCAG 2.1, 1.4.3). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

export function colourOf(tokens: Record<string, string>, name: string): string {
  const value = tokens[name];
  if (value === undefined) throw new Error(`missing token ${name}`);
  return value;
}
