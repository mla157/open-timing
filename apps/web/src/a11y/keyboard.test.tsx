import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTINGS_STORAGE_KEY } from '../features/timekeeping/settings';
import {
  FakeEventSource,
  MemorySettings,
  START_OF_DAY,
  clockText,
  installFakeEventSource,
  renderPage,
  serverRecord,
} from '../features/timekeeping/test-fixtures';
import { LIGHT_TOKENS, OUTDOOR_TOKENS } from './contrast';
import {
  allRules,
  declared,
  fixedLengthsPx,
  parseCssFile,
  resolveTokens,
  rulesFor,
  type CssRule,
} from './css-source';

/**
 * Keyboard access of the timekeeping view (Req 17.4, 17.8) and visible focus (WCAG 2.4.3, 2.1.2,
 * 2.4.7). The tests press keys with user-event and read the style sheets for the focus ring,
 * because jsdom paints nothing.
 */
beforeEach(() => {
  installFakeEventSource();
  // jsdom has no CSS.escape, which user-event needs to move between radio buttons with the
  // arrow keys. The names of the groups are plain identifiers.
  vi.stubGlobal('CSS', { escape: (value: string) => value });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

type Options = Parameters<typeof renderPage>[0];

/** Opens the page with one unassigned record, once the clock offset is measured. */
async function openReady(options: Options = {}) {
  const page = await renderPage({
    records: [
      serverRecord({ id: 's1', recordIdentifier: 'u1', effectiveTimeMs: START_OF_DAY - 5000 }),
    ],
    ...options,
  });
  await screen.findByRole('textbox', { name: /^Startnummer/ });
  await screen.findByText(/Uhrabweichung/);
  await FakeEventSource.last?.emit('open');
  await within(screen.getByRole('region', { name: 'Zeiten' })).findByRole('button', {
    name: /zuordnen/,
  });
  return page;
}

/** What a screen reader would call the element, for readable failure messages. */
function labelOf(element: Element): string {
  const input = element as HTMLInputElement;
  return (
    element.getAttribute('aria-label') ??
    input.labels?.[0]?.textContent?.trim() ??
    element.textContent?.trim() ??
    element.tagName
  );
}

const TABBABLE = 'a[href], button, input, select, textarea, summary, [tabindex]';

/**
 * The elements that Tab reaches, in the order of the document: enabled, not `tabindex="-1"`, not
 * hidden, and one radio button per group (arrow keys move inside a group).
 */
function tabStops(root: ParentNode = document): HTMLElement[] {
  const seenGroups = new Set<string>();
  return [...root.querySelectorAll<HTMLElement>(TABBABLE)].filter((element) => {
    if (element.matches(':disabled') || element.getAttribute('tabindex') === '-1') return false;
    if (element.closest('[hidden], [aria-hidden="true"], [inert]') !== null) return false;
    if (element instanceof HTMLInputElement && element.type === 'hidden') return false;
    if (element instanceof HTMLInputElement && element.type === 'radio') {
      const group = `${element.form?.id ?? ''}|${element.name}`;
      const checked = document.querySelector(`input[type="radio"][name="${element.name}"]:checked`);
      if (seenGroups.has(group) || (checked !== null && checked !== element)) return false;
      seenGroups.add(group);
    }
    return true;
  });
}

describe('timekeeping view: Tab order', () => {
  it('reaches every control once, in document order, and has no positive tabindex', async () => {
    const user = userEvent.setup();
    await openReady();
    const expected = tabStops();
    expect(expected.length).toBeGreaterThan(8);
    for (const element of document.querySelectorAll('[tabindex]')) {
      expect(Number(element.getAttribute('tabindex')), labelOf(element)).toBeLessThanOrEqual(0);
    }

    const visited: HTMLElement[] = [];
    for (let i = 0; i < expected.length; i += 1) {
      await user.tab();
      visited.push(document.activeElement as HTMLElement);
    }
    expect(visited.map(labelOf)).toEqual(expected.map(labelOf));
    expect(visited).toEqual(expected);
  });

  it('puts the controls in a sensible order: header, status, record controls, then the lists', async () => {
    const user = userEvent.setup();
    await openReady();
    const order: string[] = [];
    for (let i = 0; i < tabStops().length; i += 1) {
      await user.tab();
      order.push(labelOf(document.activeElement as Element));
    }
    const at = (label: string) => order.findIndex((entry) => entry.startsWith(label));
    // The type switch is one tab stop: the selected option (finish), the arrow keys do the rest.
    const typeSwitch = order.indexOf('Ziel');
    const assign = at('Zeit von');
    for (const label of [
      'Outdoor-Modus',
      'Station umbenennen',
      'Start erfassen',
      'Ziel erfassen',
    ]) {
      expect(at(label), label).toBeGreaterThanOrEqual(0);
    }
    expect(order.filter((label) => label === 'Start' || label === 'Ziel')).toEqual(['Ziel']);
    // The switch comes before the number input is used, the buttons before the list of times,
    // the list before the settings at the end of the page.
    expect(at('Outdoor-Modus')).toBeLessThan(at('Station umbenennen'));
    expect(at('Station umbenennen')).toBeLessThan(typeSwitch);
    expect(typeSwitch).toBeLessThan(at('Start erfassen'));
    expect(at('Start erfassen')).toBeLessThan(at('Ziel erfassen'));
    expect(at('Ziel erfassen')).toBeLessThan(assign);
    expect(assign).toBeLessThan(at('Signalton bei jeder erfassten Zeit'));
    expect(at('Signalton bei jeder erfassten Zeit')).toBeLessThan(at('Aufnahmetaste ändern'));
    expect(at('Aufnahmetaste ändern')).toBeLessThan(at('Startliste aktualisieren'));
  });

  it('has no keyboard trap: Tab leaves the last control and Shift+Tab walks back', async () => {
    const user = userEvent.setup();
    await openReady();
    const stops = tabStops();
    const first = stops[0] as HTMLElement;
    const last = stops[stops.length - 1] as HTMLElement;

    await user.tab();
    expect(document.activeElement).toBe(first);
    await user.tab({ shift: true });
    // Back out of the page's first control: to the browser, not to a control that holds focus.
    expect(document.activeElement).not.toBe(first);

    const walked: HTMLElement[] = [];
    last.focus();
    for (let i = 0; i < stops.length; i += 1) {
      walked.push(document.activeElement as HTMLElement);
      await user.tab({ shift: true });
    }
    expect(walked).toEqual([...stops].reverse());

    last.focus();
    await user.tab();
    expect(document.activeElement).not.toBe(last);
  });

  it('keeps Tab inside an open dialog and returns focus to the opener on Escape', async () => {
    const user = userEvent.setup();
    await openReady();
    const opener = within(screen.getByRole('region', { name: 'Zeiten' })).getByRole('button', {
      name: `Zeit von ${clockText(START_OF_DAY - 5000)} zuordnen`,
    });
    opener.focus();
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog', { name: 'Zeit zuordnen' });
    expect(dialog.contains(document.activeElement)).toBe(true);

    const inside = tabStops(dialog);
    expect(inside.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < inside.length * 2 + 1; i += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement), `Tab ${i + 1}`).toBe(true);
    }
    for (let i = 0; i < inside.length + 1; i += 1) {
      await user.tab({ shift: true });
      expect(dialog.contains(document.activeElement), `Shift+Tab ${i + 1}`).toBe(true);
    }

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(document.activeElement).toBe(opener);
  });
});

describe('timekeeping view: recording without a mouse (Req 17.2 to 17.4, 17.8)', () => {
  it('records with Enter, the recording key and the focused buttons, and keeps the focus', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    const uploads = () => page.server.uploads;

    // 1. Digits go to the input from anywhere on the page; Enter records and clears it.
    await user.keyboard('12{Enter}');
    await waitFor(() => {
      expect(uploads()).toHaveLength(1);
    });
    expect(uploads()[0]).toMatchObject({ type: 'finish', startNumber: 12 });
    expect((screen.getByRole('textbox', { name: /^Startnummer/ }) as HTMLInputElement).value).toBe(
      '',
    );

    // 2. Tab to the type switch, choose "Start" with the keyboard.
    const start = screen.getByRole('radio', { name: 'Start' });
    const finish = screen.getByRole('radio', { name: 'Ziel' });
    finish.focus();
    await user.keyboard('{ArrowLeft}');
    expect((start as HTMLInputElement).checked).toBe(true);
    expect(document.activeElement).toBe(start);

    // 3. The recording key records with the radio button focused, and the focus stays there.
    await user.keyboard('7{F5}');
    await waitFor(() => {
      expect(uploads()).toHaveLength(2);
    });
    expect(uploads()[1]).toMatchObject({ type: 'start', startNumber: 7 });
    expect(document.activeElement).toBe(start);

    // 4. Enter on the focused finish button records a finish time without a pointer.
    const finishButton = screen.getByRole('button', { name: 'Ziel erfassen' });
    finishButton.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(uploads()).toHaveLength(3);
    });
    expect(uploads()[2]).toMatchObject({ type: 'finish' });
    expect(document.activeElement).toBe(finishButton);

    // 5. Space does the same on the start button.
    const startButton = screen.getByRole('button', { name: 'Start erfassen' });
    startButton.focus();
    await user.keyboard(' ');
    await waitFor(() => {
      expect(uploads()).toHaveLength(4);
    });
    expect(uploads()[3]).toMatchObject({ type: 'start' });
    expect(document.activeElement).toBe(startButton);
  });

  it('works in outdoor mode the same way', async () => {
    const user = userEvent.setup();
    const settings = new MemorySettings();
    settings.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ outdoor: true }));
    const page = await openReady({ settings });
    expect(document.documentElement.getAttribute('data-outdoor')).toBe('true');
    await user.keyboard('7{Enter}');
    await waitFor(() => {
      expect(page.server.uploads).toHaveLength(1);
    });
  });
});

describe('focus is visible (WCAG 2.4.7)', () => {
  const base = parseCssFile('styles/base.css');
  const timekeeping = parseCssFile('features/timekeeping/timekeeping.css');
  const ring = rulesFor(base, ':focus-visible')[0] as CssRule;

  it('draws a solid ring on every focused element, offset from it', () => {
    expect(ring).toBeDefined();
    expect(declared(ring, 'outline')).toBe('var(--focus-width) solid var(--color-focus)');
    expect(declared(ring, 'outline-offset')).toBe('2px');
  });

  it.each([
    ['normal display', LIGHT_TOKENS, 3],
    ['outdoor mode', OUTDOOR_TOKENS, 5],
  ] as const)('is at least %i px wide in the %s', (_mode, tokens, minimum) => {
    const width = fixedLengthsPx(resolveTokens('var(--focus-width)', tokens))[0];
    expect(width).toBeGreaterThanOrEqual(minimum);
  });

  it('draws the ring around the whole option of the type switch', () => {
    // The radio button is transparent and covers the option, so the option shows the ring.
    const radio = rulesFor(timekeeping, '.timekeeping-type__option input')[0] as CssRule;
    expect(declared(radio, 'opacity')).toBe('0');
    const option = rulesFor(timekeeping, '.timekeeping-type__option:has(input:focus-visible)')[0];
    expect(option).toBeDefined();
    expect(declared(option as CssRule, 'outline')).toBe(
      'var(--focus-width) solid var(--color-focus)',
    );
  });

  it('never removes the outline of a control', () => {
    // Containers that take focus by script after navigation or an action are not controls.
    const PROGRAMMATIC_FOCUS = new Set(["main[tabindex='-1']:focus", '.admin-notice:focus']);
    const offenders = allRules()
      .filter((rule) =>
        rule.declarations.some(
          ({ property, value }) =>
            (property === 'outline' && /^(none|0)\b/.test(value)) ||
            (property === 'outline-style' && value === 'none') ||
            (property === 'outline-width' && /^0/.test(value)),
        ),
      )
      .flatMap((rule) => rule.selectors)
      .filter((selector) => !PROGRAMMATIC_FOCUS.has(selector));
    expect(offenders).toEqual([]);
  });

  it('keeps the skip link out of sight only until it has focus', () => {
    const rules = parseCssFile('components/skip-link.css');
    expect(declared(rulesFor(rules, '.skip-link')[0] as CssRule, 'transform')).toMatch(
      /translateY\(-\d+%\)/,
    );
    expect(declared(rulesFor(rules, '.skip-link:focus')[0] as CssRule, 'transform')).toBe('none');
  });
});
