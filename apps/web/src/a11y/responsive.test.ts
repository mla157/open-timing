import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LIGHT_TOKENS, OUTDOOR_TOKENS } from './contrast';
import {
  SRC_DIR,
  allRules,
  declared,
  fixedLengthsPx,
  isPrintOnly,
  parseCss,
  parseCssFile,
  resolveTokens,
  rulesFor,
  type CssRule,
} from './css-source';

/**
 * Responsive checks at 360 CSS pixels (Req 6.1, 6.2, 20.4).
 *
 * jsdom has no layout engine, so "no horizontal scrolling" and "44 px" cannot be measured here.
 * These tests read the style sheets and guard the rules that make them true in a browser. They
 * fail when someone adds a fixed width, a wide minimum width, an unwrapped row, a table outside
 * its scroll box or a target smaller than 44 px. The browser checks that remain are listed in
 * apps/web/README.md ("Browser checks").
 *
 * Rules checked, for every style sheet below apps/web/src (print-only rules excepted):
 *   R1  `width`, `min-width`, `flex-basis`, `flex` and `grid-template-columns` force no fixed
 *       length wider than the viewport minus the page padding (328 px). `min(100%, 20rem)`
 *       passes, `20rem` passes, `30rem` fails.
 *   R2  `min-width` never exceeds 360 px, on any selector, and the page-level containers
 *       (.container, .app, .app-main, .timekeeping, form and dialog columns) set none that is
 *       wider than 0.
 *   R3  Narrow-screen layouts start at 360 px: every `max-width` media query is at least 360 px.
 *   R4  A flex row either wraps, is a column, or is listed below as a row that cannot overflow.
 *   R5  Horizontal scroll areas (`overflow-x: auto|scroll`) exist only in `.table-wrap` and
 *       `pre`; every `<table>` is inside `.table-wrap` or becomes cards below 40rem.
 *   R6  The base sheet lets long words wrap, bounds images, and fills the width with
 *       `width: 100%` plus a `max-width` instead of a fixed width; the viewport meta tag allows
 *       zooming.
 *   R7  Touch targets: `.button`, `.timekeeping-action` and the type switch resolve to at least
 *       44 px in both token sets, two buttons fit side by side at 360 px, and the radio buttons
 *       of the type switch cover their option.
 */
const VIEWPORT = 360;
/** The page keeps 1rem of padding on each side (`.container`). */
const CONTENT = VIEWPORT - 2 * 16;
const MIN_TARGET = 44;

const rules = allRules();
const screenRules = rules.filter((rule) => !isPrintOnly(rule));

const describeRule = (rule: CssRule, property: string, value: string) =>
  `${rule.file}: ${rule.selector} { ${property}: ${value} }`;

describe('the CSS reader', () => {
  const sample = parseCss(`
    /* comment { } */
    .a, .b > .c { width: calc(100% - 2rem); content: '; }'; }
    @media (max-width: 40rem) { .a { min-width: 0 } }
    @media print { @page { margin: 1cm } }
  `);
  it('reads selectors, declarations, strings and nested conditions', () => {
    expect(sample.map((rule) => rule.selector)).toEqual(['.a, .b > .c', '.a', '@page']);
    expect(sample[0]?.selectors).toEqual(['.a', '.b > .c']);
    expect(sample[0]?.declarations.map((d) => d.property)).toEqual(['width', 'content']);
    expect(sample[1]?.conditions).toEqual(['@media (max-width: 40rem)']);
    expect(sample[2] === undefined ? false : isPrintOnly(sample[2])).toBe(true);
  });
  it('measures fixed lengths and ignores what a container or min() caps', () => {
    expect(fixedLengthsPx('20rem')).toEqual([320]);
    expect(fixedLengthsPx('min(100%, 20rem)')).toEqual([]);
    expect(fixedLengthsPx('1 1 14rem')).toEqual([224]);
    expect(fixedLengthsPx('repeat(auto-fill, minmax(min(100%, 16rem), 1fr))')).toEqual([]);
    expect(fixedLengthsPx('calc(var(--target-size) * 2.5)')).toEqual([]);
    expect(fixedLengthsPx('480px')).toEqual([480]);
  });
  it('finds the rules of every view', () => {
    expect(rules.length).toBeGreaterThan(150);
    for (const file of [
      'styles/base.css',
      'components/table.css',
      'features/timekeeping/timekeeping.css',
      'features/results/results.css',
      'features/registration/registration.css',
      'features/login/login.css',
      'features/admin/admin.css',
    ]) {
      expect(
        rules.some((rule) => rule.file === file),
        file,
      ).toBe(true);
    }
  });
});

describe('R1: no fixed width wider than the screen', () => {
  const WIDTH_PROPERTIES = new Set([
    'width',
    'min-width',
    'inline-size',
    'min-inline-size',
    'flex-basis',
    'flex',
    'grid-template-columns',
  ]);
  it('declares none above 328 px', () => {
    const offenders: string[] = [];
    for (const rule of screenRules) {
      for (const { property, value } of rule.declarations) {
        if (!WIDTH_PROPERTIES.has(property)) continue;
        const lengths = fixedLengthsPx(value);
        // Columns add up; for the other properties the largest value is the width.
        const total =
          property === 'grid-template-columns'
            ? lengths.reduce((sum, length) => sum + length, 0)
            : Math.max(0, ...lengths);
        if (total > CONTENT) offenders.push(describeRule(rule, property, value));
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('R2: no minimum width above 360 px', () => {
  it('on any selector', () => {
    const offenders = screenRules.flatMap((rule) =>
      rule.declarations
        .filter(({ property }) => property === 'min-width')
        .filter(({ value }) => Math.max(0, ...fixedLengthsPx(value)) > VIEWPORT)
        .map(({ property, value }) => describeRule(rule, property, value)),
    );
    expect(offenders).toEqual([]);
  });

  it('and the containers of the pages set no fixed minimum', () => {
    const containers = [
      '.container',
      '.app',
      '.app-main',
      '.timekeeping',
      '.registration-form',
      '.admin-form',
      '.dialog',
      '.results-password',
    ];
    for (const selector of containers) {
      const found = rulesFor(screenRules, selector);
      expect(found.length, selector).toBeGreaterThan(0);
      for (const rule of found) {
        const minWidth = declared(rule, 'min-width');
        expect(
          minWidth === undefined || fixedLengthsPx(minWidth).every((px) => px === 0),
          `${selector} min-width: ${minWidth}`,
        ).toBe(true);
      }
    }
  });
});

describe('R3: narrow layouts apply at 360 px', () => {
  it('uses max-width media queries of at least 360 px', () => {
    const queries = new Set(
      rules.flatMap((rule) => rule.conditions).filter((c) => /max-width/.test(c)),
    );
    expect(queries.size).toBeGreaterThan(0);
    for (const query of queries) {
      for (const match of query.matchAll(/max-width:\s*([\d.]+)(px|rem|em)/g)) {
        const px = fixedLengthsPx(`${match[1]}${match[2]}`)[0] ?? 0;
        expect(px, query).toBeGreaterThanOrEqual(VIEWPORT);
      }
    }
  });

  it('puts the label above the value of the event facts and stacks the filter at 360 px', () => {
    const stacked = (selector: string) =>
      screenRules.filter(
        (rule) =>
          rule.selectors.includes(selector) &&
          rule.conditions.some((c) => /max-width/.test(c)) &&
          /minmax\(0,\s*1fr\)/.test(declared(rule, 'grid-template-columns') ?? ''),
      );
    expect(stacked('.registration-event__facts')).toHaveLength(1);
    expect(stacked('.admin-filter')).toHaveLength(1);
  });
});

describe('R4: rows wrap instead of overflowing', () => {
  /**
   * Flex rows that do not wrap, and why they cannot overflow: they hold one line of content
   * that is centered in a box of its own size, an icon next to text that shrinks, or a title
   * next to a close button.
   */
  const NOWRAP_ROWS: Record<string, string> = {
    '.button': 'one label, centered; the label wraps (text-align: center)',
    '.timekeeping-type__option': 'one label, centered in its grid cell (minmax(0, 1fr))',
    '.timekeeping-warning': 'icon (flex: none) and a text that shrinks and wraps',
    '.alert': 'icon (flex: none) and a body with min-width: 0',
    '.field__error': 'icon (flex: none) and a text that wraps',
    '.table__sort': 'the sort button of one column heading',
    '.dialog__header': 'a title that wraps and a close button (flex: none)',
    '.skip-link': 'one short label, positioned out of the flow',
    '.dialog-overlay': 'centers one dialog that is width: 100% with max-width',
    '.checkbox__row': 'fixed 1.5rem box (flex: none) and a label that takes the rest and wraps',
    '.checkbox__label': 'one label, vertically centered',
    '.loading': 'spinner (flex: none) and one line of text that wraps',
    '.login__actions a': 'one link label',
    '.app-header__brand': 'the name of the app and nothing else',
    '.app-header__nav a': 'one link label',
    '.app-header__logo-badge': 'the stopwatch icon alone, centered in its tile',
    '.app-header__user-chip': 'avatar (flex: none) and a name truncated at 10rem',
    '.app-header__avatar': 'the initials alone, centered',
    '.language-switcher': 'the select alone in flow; its icon is absolutely positioned',
    '.language-switcher__icon': 'one decorative icon, absolutely positioned over the select',
    '.theme-switcher': 'the select alone in flow; its icon is absolutely positioned',
    '.theme-switcher__icon': 'one decorative icon, absolutely positioned over the select',
    '.admin-nav a': 'one link label',
    '.admin-tabs a': 'one link label',
    '.results-table td[data-label]': 'label and value of a card row; both wrap (gap, no nowrap)',
  };

  it('has every flex row wrap, run as a column, or be a listed single line', () => {
    const offenders: string[] = [];
    for (const rule of screenRules) {
      const display = declared(rule, 'display');
      if (display !== 'flex' && display !== 'inline-flex') continue;
      const direction = declared(rule, 'flex-direction');
      const wrap = declared(rule, 'flex-wrap');
      if (direction === 'column' || wrap === 'wrap') continue;
      if (rule.selectors.every((selector) => selector in NOWRAP_ROWS)) continue;
      offenders.push(`${rule.file}: ${rule.selector}`);
    }
    expect(offenders).toEqual([]);
  });

  it('lists only rows that still exist', () => {
    const selectors = new Set(screenRules.flatMap((rule) => rule.selectors));
    for (const selector of Object.keys(NOWRAP_ROWS)) {
      expect(selectors.has(selector), selector).toBe(true);
    }
  });

  it('wraps the rows of the timekeeping view that carry several controls', () => {
    for (const selector of [
      '.timekeeping-station-line',
      '.timekeeping-station__actions',
      '.timekeeping-clock',
      '.timekeeping-chips',
      '.timekeeping-status__actions',
      '.timekeeping-records__head',
      '.timekeeping-settings__buttons',
    ]) {
      const [rule] = rulesFor(screenRules, selector);
      expect(declared(rule as CssRule, 'flex-wrap'), selector).toBe('wrap');
    }
  });

  it('keeps the two columns of the record buttons and the type switch shrinkable', () => {
    const [rule] = rulesFor(screenRules, '.timekeeping-actions');
    expect(declared(rule as CssRule, 'grid-template-columns')).toBe('repeat(2, minmax(0, 1fr))');
    expect(rule?.selectors).toContain('.timekeeping-type__options');
  });
});

describe('R5: tables scroll inside their own box', () => {
  const sourceFiles = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? sourceFiles(join(dir, entry.name))
        : /\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name)
          ? [join(dir, entry.name)]
          : [],
    );

  it('allows horizontal scrolling only in .table-wrap and pre', () => {
    const scrolling = screenRules
      .filter((rule) =>
        rule.declarations.some(
          ({ property, value }) =>
            (property === 'overflow-x' || property === 'overflow') &&
            /\b(auto|scroll)\b/.test(value),
        ),
      )
      .flatMap((rule) => rule.selectors)
      .sort();
    // `overflow-y: auto` of the dialog body is vertical and not listed here.
    expect(scrolling).toEqual(['.table-wrap', 'pre']);
  });

  it('bounds .table-wrap to the page width', () => {
    const [wrap] = rulesFor(parseCssFile('components/table.css'), '.table-wrap');
    expect(declared(wrap as CssRule, 'max-width')).toBe('100%');
    expect(declared(wrap as CssRule, 'overflow-x')).toBe('auto');
  });

  it('renders every <table> of the app inside .table-wrap or as cards on narrow screens', () => {
    const tables = sourceFiles(SRC_DIR)
      .filter((file) => /<table\b/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(SRC_DIR, file).replace(/\\/g, '/'));
    // Everything else uses the `Table` component; a new raw table must be added here on purpose.
    expect(tables).toEqual(['components/Table.tsx', 'features/results/ResultsTable.tsx']);

    const table = readFileSync(join(SRC_DIR, 'components/Table.tsx'), 'utf8');
    expect(table.indexOf('className="table-wrap"')).toBeGreaterThan(-1);
    expect(table.indexOf('className="table-wrap"')).toBeLessThan(table.indexOf('<table'));

    // The results table turns into cards below 40rem (640 px), which includes 360 px.
    const cards = rules.filter(
      (rule) =>
        rule.file === 'features/results/results.css' &&
        rule.conditions.includes('@media screen and (max-width: 40rem)') &&
        rule.selectors.includes('.results-table'),
    );
    expect(cards.map((rule) => declared(rule, 'display'))).toContain('block');
  });

  it('leaves the scroll box of the start list only on paper', () => {
    const unscrolled = rules.filter(
      (rule) => declared(rule, 'overflow') === 'visible' && rule.selector.includes('.table-wrap'),
    );
    expect(unscrolled.length).toBeGreaterThan(0);
    expect(unscrolled.every(isPrintOnly)).toBe(true);
  });
});

describe('R6: the base sheet and the document allow a narrow screen', () => {
  const base = parseCssFile('styles/base.css');

  it('wraps long words, bounds media and fills the width fluidly', () => {
    expect(declared(rulesFor(base, 'body')[0] as CssRule, 'overflow-wrap')).toBe('anywhere');
    expect(declared(rulesFor(base, 'img')[0] as CssRule, 'max-width')).toBe('100%');
    const container = rulesFor(base, '.container')[0] as CssRule;
    expect(declared(container, 'width')).toBe('100%');
    expect(declared(container, 'max-width')).toBe('var(--content-width)');
    expect(declared(container, 'padding-inline')).toBe('var(--space-3)');
    expect(declared(rulesFor(base, '*')[0] as CssRule, 'box-sizing')).toBe('border-box');
  });

  it('scales text with the user setting: no pixel font size on html or body', () => {
    for (const selector of ['html', 'body']) {
      for (const rule of rulesFor(base, selector)) {
        expect(declared(rule, 'font-size') ?? '1rem', selector).not.toMatch(/px/);
      }
    }
  });

  it('keeps the clock and the number input fluid in the timekeeping view', () => {
    const timekeeping = parseCssFile('features/timekeeping/timekeeping.css');
    for (const selector of [
      '.timekeeping-clock__value',
      "html[data-outdoor='true'] .timekeeping-clock__value",
      '.timekeeping-input .field__control',
      "html[data-outdoor='true'] .timekeeping-input .field__control",
    ]) {
      const size = declared(rulesFor(timekeeping, selector)[0] as CssRule, 'font-size');
      expect(size, selector).toMatch(/^clamp\([^)]*\d+vw/);
    }
    // The page column can shrink below the width of its content.
    expect(declared(rulesFor(timekeeping, '.timekeeping')[0] as CssRule, 'min-width')).toBe('0');
    expect(declared(rulesFor(timekeeping, '.timekeeping > *')[0] as CssRule, 'min-width')).toBe(
      '0',
    );
  });

  it('allows zooming in the viewport meta tag (WCAG 1.4.4, 1.4.10)', () => {
    const html = readFileSync(join(SRC_DIR, '..', 'index.html'), 'utf8');
    const viewport = /<meta\s+name="viewport"\s+content="([^"]*)"/.exec(html)?.[1] ?? '';
    expect(viewport).toContain('width=device-width');
    expect(viewport).not.toMatch(/user-scalable\s*=\s*(no|0)|maximum-scale/);
  });
});

describe('R7: touch targets of at least 44 px (Req 6.2)', () => {
  const timekeeping = parseCssFile('features/timekeeping/timekeeping.css');
  const button = parseCssFile('components/button.css');

  /** `min-height` or `min-width` of the first rule for `selector`, in CSS pixels. */
  function minimum(
    sheet: CssRule[],
    selector: string,
    property: 'min-height' | 'min-width',
    tokens: Record<string, string>,
  ): number {
    const rule = rulesFor(sheet, selector).find((r) => declared(r, property) !== undefined);
    const value = declared(rule as CssRule, property) ?? '';
    return Math.max(0, ...fixedLengthsPx(resolveTokens(value, tokens)));
  }

  describe.each([
    ['normal display', LIGHT_TOKENS],
    ['outdoor mode', OUTDOOR_TOKENS],
  ])('in the %s', (_name, tokens) => {
    it('gives the base button 44 px in both directions', () => {
      expect(minimum(button, '.button', 'min-height', tokens)).toBeGreaterThanOrEqual(MIN_TARGET);
      expect(minimum(button, '.button', 'min-width', tokens)).toBeGreaterThanOrEqual(MIN_TARGET);
    });
    it('gives the start and finish buttons 44 px', () => {
      expect(
        minimum(timekeeping, '.timekeeping-action', 'min-height', tokens),
      ).toBeGreaterThanOrEqual(MIN_TARGET);
    });
    it('gives the type switch 44 px', () => {
      expect(
        minimum(timekeeping, '.timekeeping-type__option', 'min-height', tokens),
      ).toBeGreaterThanOrEqual(MIN_TARGET);
    });
  });

  it('puts the two record buttons side by side with at least 44 px each at 360 px', () => {
    const [grid] = rulesFor(timekeeping, '.timekeeping-actions');
    const gap = fixedLengthsPx(resolveTokens(declared(grid as CssRule, 'gap') ?? '', LIGHT_TOKENS));
    const columnWidth = (CONTENT - (gap[0] ?? 0)) / 2;
    expect(declared(grid as CssRule, 'grid-template-columns')).toContain('repeat(2,');
    expect(columnWidth).toBeGreaterThanOrEqual(MIN_TARGET);
  });

  it('lets the radio buttons of the switch cover their whole option', () => {
    const [option] = rulesFor(timekeeping, '.timekeeping-type__option');
    expect(declared(option as CssRule, 'position')).toBe('relative');
    const [radio] = rulesFor(timekeeping, '.timekeeping-type__option input');
    expect(declared(radio as CssRule, 'position')).toBe('absolute');
    expect(declared(radio as CssRule, 'inset')).toBe('0');
    expect(declared(radio as CssRule, 'width')).toBe('100%');
    expect(declared(radio as CssRule, 'height')).toBe('100%');
  });

  it('uses the base button for the record buttons, so its minimum applies as well', () => {
    const controls = readFileSync(join(SRC_DIR, 'features/timekeeping/RecordControls.tsx'), 'utf8');
    expect(controls.match(/<Button\b[^>]*?className="timekeeping-action"/gs)).toHaveLength(2);
  });

  it('measures targets in rem against the 16 px default, which html and body leave alone', () => {
    expect(fixedLengthsPx(resolveTokens('var(--target-size)', LIGHT_TOKENS))).toEqual([44]);
    expect(fixedLengthsPx(resolveTokens('var(--target-size)', OUTDOOR_TOKENS))).toEqual([56]);
  });
});
