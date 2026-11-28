import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/read-source';

/**
 * jsdom has no layout, so the rules behind the touch targets and the outdoor scaling are checked
 * in the style sheet. The full accessibility and responsive suite is task 16.6.
 */
const source = readSource('features/timekeeping/timekeeping.css');
/** Without comments, which mention file names. */
const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
const theme = readSource('styles/theme.css');

/** The declarations of the first rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\n)${escaped}\\s*{([^}]*)}`).exec(css);
  expect(match, selector).not.toBeNull();
  return match?.[1] ?? '';
}

describe('timekeeping.css', () => {
  it('uses only tokens of the theme, so outdoor mode applies', () => {
    const declared = new Set([...theme.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
    const used = [...css.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1] ?? '');
    expect(used.length).toBeGreaterThan(0);
    for (const name of used) expect(declared.has(name), name).toBe(true);
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it('prefixes every class with timekeeping-', () => {
    const classes = [...css.matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1] ?? '');
    // Shared classes of the base components that the view adjusts inside its own wrappers.
    const shared = new Set(['field', 'field__control', 'icon']);
    const foreign = classes.filter((name) => !name.startsWith('timekeeping') && !shared.has(name));
    expect(foreign).toEqual([]);
  });

  it('makes the start and finish buttons much larger than 44 px', () => {
    const rem = Number(/min-height:\s*([\d.]+)rem/.exec(rule('.timekeeping-action'))?.[1]);
    expect(rem * 16).toBeGreaterThanOrEqual(44);
    expect(theme).toMatch(/--target-size:\s*2\.75rem/);
    expect(rule('.timekeeping-type__option')).toContain('min-height: var(--target-size)');
  });

  it('scales the clock and the input with the screen width in outdoor mode (Req 20.3)', () => {
    expect(rule("html[data-outdoor='true'] .timekeeping-clock__value")).toMatch(
      /font-size:\s*clamp\([^)]*vw/,
    );
    expect(rule("html[data-outdoor='true'] .timekeeping-input .field__control")).toMatch(
      /font-size:\s*clamp\([^)]*vw/,
    );
  });

  it('never scrolls sideways: no fixed widths and no horizontal scroll areas', () => {
    expect(css).not.toMatch(/overflow-x:\s*(auto|scroll)/);
    expect(css).not.toMatch(/(?<![\w-])(min-)?width:\s*[1-9][\d.]*(px|rem|em|vw|ch)/);
  });

  it('is loaded by the page', () => {
    expect(readSource('features/timekeeping/TimekeepingPage.tsx')).toContain(
      "import './timekeeping.css'",
    );
  });
});
