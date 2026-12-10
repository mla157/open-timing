import { describe, expect, it } from 'vitest';
import { readSource } from '../test/read-source';

const css = readSource('styles/theme.css');

/** The custom properties declared in the rule whose selector contains `selector`. */
function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  expect(start, `selector ${selector}`).toBeGreaterThanOrEqual(0);
  const block = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  return Object.fromEntries(
    [...block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1] ?? '', (m[2] ?? '').trim()]),
  );
}

const light = tokens(':root {');
const dark = { ...light, ...tokens("html[data-theme='dark']") };
const outdoor = { ...light, ...tokens("html[data-outdoor='true']") };

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (match === null) throw new Error(`not a #rrggbb colour: ${hex}`);
  const n = parseInt(match[1] ?? '', 16);
  return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** Contrast ratio of WCAG 2.1 (1.4.3). */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

const colour = (theme: Record<string, string>, name: string): string => {
  const value = theme[name];
  if (value === undefined) throw new Error(`missing token ${name}`);
  return value;
};

/** Pairs of [foreground, background] tokens that appear together. */
const TEXT_PAIRS: [string, string][] = [
  ['--color-text', '--color-bg'],
  ['--color-text', '--color-surface'],
  ['--color-text-muted', '--color-bg'],
  ['--color-text-muted', '--color-surface'],
  ['--color-link', '--color-bg'],
  ['--color-on-primary', '--color-primary'],
  ['--color-on-primary', '--color-primary-hover'],
  ['--color-on-danger', '--color-danger'],
  ['--color-on-danger', '--color-danger-hover'],
  ['--color-danger', '--color-bg'],
  ['--color-danger', '--color-danger-bg'],
  ['--color-text', '--color-info-bg'],
  ['--color-text', '--color-success-bg'],
  ['--color-text', '--color-warning-bg'],
  ['--color-text', '--color-danger-bg'],
];

/** Pairs of component outlines and the background they sit on: 3:1 (WCAG 1.4.11). */
const COMPONENT_PAIRS: [string, string][] = [
  ['--color-border-strong', '--color-bg'],
  ['--color-border-strong', '--color-surface'],
  ['--color-focus', '--color-bg'],
  ['--color-focus', '--color-surface'],
  ['--color-info-border', '--color-info-bg'],
  ['--color-success-border', '--color-success-bg'],
  ['--color-warning-border', '--color-warning-bg'],
  ['--color-danger-border', '--color-danger-bg'],
];

describe('theme colours (WCAG 2.1 AA, Req 13.4)', () => {
  it.each(TEXT_PAIRS)('%s on %s has at least 4.5:1', (fg, bg) => {
    expect(contrast(colour(light, fg), colour(light, bg))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(COMPONENT_PAIRS)('%s on %s has at least 3:1', (fg, bg) => {
    expect(contrast(colour(light, fg), colour(light, bg))).toBeGreaterThanOrEqual(3);
  });
});

describe('dark scheme colours (data-theme="dark")', () => {
  it.each(TEXT_PAIRS)('%s on %s has at least 4.5:1', (fg, bg) => {
    expect(contrast(colour(dark, fg), colour(dark, bg))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(COMPONENT_PAIRS)('%s on %s has at least 3:1', (fg, bg) => {
    expect(contrast(colour(dark, fg), colour(dark, bg))).toBeGreaterThanOrEqual(3);
  });
});

describe('outdoor mode colours (Req 20.2)', () => {
  it('is declared after the dark scheme, so it wins in the cascade', () => {
    expect(css.indexOf("html[data-outdoor='true']")).toBeGreaterThan(
      css.indexOf("html[data-theme='dark']"),
    );
  });

  it.each([...TEXT_PAIRS, ...COMPONENT_PAIRS])('%s on %s has at least 7:1', (fg, bg) => {
    expect(contrast(colour(outdoor, fg), colour(outdoor, bg))).toBeGreaterThanOrEqual(7);
  });

  it('makes type, borders and targets larger', () => {
    const rem = (theme: Record<string, string>, name: string) => parseFloat(colour(theme, name));
    expect(rem(outdoor, '--font-size-base')).toBeGreaterThan(rem(light, '--font-size-base'));
    expect(rem(outdoor, '--border-width')).toBeGreaterThan(rem(light, '--border-width'));
    expect(rem(outdoor, '--target-size')).toBeGreaterThan(rem(light, '--target-size'));
    expect(rem(outdoor, '--focus-width')).toBeGreaterThan(rem(light, '--focus-width'));
  });
});

describe('touch targets (Req 6.2)', () => {
  it('are at least 44 CSS pixels at the default font size', () => {
    expect(parseFloat(colour(light, '--target-size')) * 16).toBeGreaterThanOrEqual(44);
  });
});
