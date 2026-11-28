import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/read-source';

/**
 * jsdom has no layout, so the rules that keep the page free of horizontal scrolling at 360 px
 * (Req 7.8) and make it printable are checked in the style sheet.
 */
const css = readSource('features/results/results.css');
const theme = readSource('styles/theme.css');

/** The rules inside the `@media` block that starts with `query`. */
function mediaBlock(query: string): string {
  const start = css.indexOf(`@media ${query}`);
  expect(start, `@media ${query}`).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++;
    if (css[i] === '}' && --depth === 0) return css.slice(css.indexOf('{', start) + 1, i);
  }
  throw new Error('unclosed @media block');
}

describe('results.css', () => {
  it('uses only tokens of the theme, so outdoor mode applies', () => {
    const declared = new Set([...theme.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
    const used = [...css.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1] ?? '');
    expect(used.length).toBeGreaterThan(0);
    for (const name of used) expect(declared.has(name), name).toBe(true);
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it('stacks the rows into cards on narrow screens, not into a sideways scroll area', () => {
    const narrow = mediaBlock('screen and (max-width: 40rem)');
    expect(narrow).toMatch(/\.results-table__row\s*{[^}]*display:\s*grid/);
    expect(narrow).toMatch(/td\[data-label\]::before\s*{[^}]*content:\s*attr\(data-label\)/);
    expect(css).not.toMatch(/overflow-x:\s*(auto|scroll)/);
    // No minimum or fixed width that could be wider than 320 px (the 1px is the hidden header).
    expect(css).not.toMatch(/min-width:/);
    expect(css).not.toMatch(/(?<![\w-])width:\s*(?!100%|1px)\d/);
  });

  it('keeps the column headers for assistive technology when the cards replace them', () => {
    const narrow = mediaBlock('screen and (max-width: 40rem)');
    const thead = /\.results-table thead\s*{([^}]*)}/.exec(narrow)?.[1] ?? '';
    expect(thead).toMatch(/clip-path:\s*inset\(50%\)/);
    expect(thead).not.toMatch(/display:\s*none|visibility:\s*hidden/);
  });

  it('does not stack the table for print, which is wider than 40rem anyway', () => {
    expect(css).not.toMatch(/@media\s+(?!screen)[^{]*max-width/);
    const print = mediaBlock('print');
    expect(print).toMatch(/\.results-table thead\s*{[^}]*display:\s*table-header-group/);
    expect(print).toMatch(/break-inside:\s*avoid/);
  });

  it('is loaded by the page', () => {
    expect(readSource('features/results/ResultsPage.tsx')).toContain("import './results.css'");
  });
});
