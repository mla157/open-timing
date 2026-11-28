import { describe, expect, it } from 'vitest';
import { colourOf, contrastRatio, LIGHT_TOKENS, OUTDOOR_TOKENS } from './contrast';
import { allRules, cssFiles, isPrintOnly } from './css-source';

/**
 * Colour contrast cannot be measured in jsdom (no style sheet, no layout), so the WCAG ratios
 * are computed from the tokens of styles/theme.css, for the normal display and for outdoor mode.
 *
 * styles/theme.test.ts already checks the main pairs (text on page and surface, button labels,
 * links, focus ring and outlines on page and surface). This file adds the pairs it leaves out:
 * muted text and links on the tinted alert backgrounds, the fills and borders of buttons and
 * alerts against the page, and the focus ring on tinted backgrounds. The limits are:
 *
 *   text                          >= 4.5:1 (WCAG 1.4.3), >= 7:1 in outdoor mode (Req 20.2)
 *   components (borders, icons)   >= 3:1   (WCAG 1.4.11), >= 7:1 in outdoor mode (Req 20.2)
 */
type Pair = [foreground: string, background: string];

const TINTS = [
  '--color-info-bg',
  '--color-success-bg',
  '--color-warning-bg',
  '--color-danger-bg',
] as const;

/** Text that appears on a coloured background. */
const TEXT_PAIRS: Pair[] = [
  ...TINTS.map((tint): Pair => ['--color-text-muted', tint]),
  ['--color-link', '--color-surface'],
  ['--color-link', '--color-info-bg'],
  ['--color-danger', '--color-surface'],
];

/** Fills, borders and icons that make a control or a message recognizable. */
const COMPONENT_PAIRS: Pair[] = [
  ['--color-primary', '--color-bg'],
  ['--color-primary', '--color-surface'],
  ['--color-primary-hover', '--color-bg'],
  ['--color-danger', '--color-bg'],
  ['--color-danger-hover', '--color-bg'],
  ['--color-info-border', '--color-bg'],
  ['--color-success-border', '--color-bg'],
  ['--color-warning-border', '--color-bg'],
  ['--color-danger-border', '--color-bg'],
  ['--color-border-strong', '--color-info-bg'],
  ['--color-border-strong', '--color-warning-bg'],
  // The focus ring of a link or button inside an alert.
  ...TINTS.map((tint): Pair => ['--color-focus', tint]),
];

const ratio = (tokens: Record<string, string>, [fg, bg]: Pair) =>
  contrastRatio(colourOf(tokens, fg), colourOf(tokens, bg));

describe('normal display', () => {
  it.each(TEXT_PAIRS)('text %s on %s has at least 4.5:1', (fg, bg) => {
    expect(ratio(LIGHT_TOKENS, [fg, bg])).toBeGreaterThanOrEqual(4.5);
  });
  it.each(COMPONENT_PAIRS)('component %s against %s has at least 3:1', (fg, bg) => {
    expect(ratio(LIGHT_TOKENS, [fg, bg])).toBeGreaterThanOrEqual(3);
  });
});

describe('outdoor mode (Req 20.2)', () => {
  it.each([...TEXT_PAIRS, ...COMPONENT_PAIRS])('%s against %s has at least 7:1', (fg, bg) => {
    expect(ratio(OUTDOOR_TOKENS, [fg, bg])).toBeGreaterThanOrEqual(7);
  });
});

describe('the style sheets use only the colour tokens', () => {
  const rules = allRules();

  it('declare colours in theme.css only, so outdoor mode reaches every component', () => {
    const offenders = rules
      .filter((rule) => rule.file !== 'styles/theme.css' && !isPrintOnly(rule))
      .flatMap((rule) =>
        rule.declarations
          .filter(({ value }) =>
            /#[0-9a-f]{3,8}\b|\b(rgb|hsl)a?\(|(?<![\w-])(white|black)\b/i.test(value),
          )
          .map(({ property, value }) => `${rule.file} ${rule.selector} { ${property}: ${value} }`),
      );
    expect(offenders).toEqual([]);
  });

  it('read the style sheets of all views', () => {
    // Guards the checks above against finding nothing.
    expect(cssFiles().length).toBeGreaterThanOrEqual(15);
    expect(rules.length).toBeGreaterThan(150);
  });
});
