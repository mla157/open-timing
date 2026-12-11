import { test, expect } from '@playwright/test';
import { addStyleTagAllowingCsp, expectNoAxeViolations } from './axe';
import {
  ADMIN,
  ensureAdmin,
  login,
  openTimekeeping,
  resolveEventId,
  waitForThemeToSettle,
} from './support';

/** Set by the smoke chain and reused by the accessibility checks below. */
let eventId = '';

/**
 * A browser-level smoke test of the flows that jsdom cannot check: the real setup form, the
 * session cookie, navigation, the account page and the responsive layout at 360 px.
 */
test.describe.serial('browser smoke', () => {
  test('creates the first administrator on a fresh instance', async ({ page }) => {
    await ensureAdmin(page);
    await expect(page).toHaveURL(/\/admin$/);

    // The footer names the version, links the commit and the repository.
    const footer = page.getByRole('contentinfo');
    await expect(footer.getByText(/^Version \d+\.\d+/)).toBeVisible();
    await expect(footer.getByRole('link', { name: 'e2e0123' })).toHaveAttribute(
      'href',
      /github\.com\/mla157\/open-timing\/commit\//,
    );
    await expect(footer.getByRole('link', { name: 'Source code on GitHub' })).toHaveAttribute(
      'href',
      'https://github.com/mla157/open-timing',
    );
  });

  test('signs in, updates the account name and signs in again', async ({ page }) => {
    await login(page);
    await page.goto('/account');
    await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
    await expect(page.getByText('This session')).toBeVisible();

    await page.getByLabel(/^Display name/).fill(`${ADMIN.name} Renamed`);
    await page.getByRole('button', { name: 'Save name' }).click();
    await expect(page.getByText('Your name was saved.')).toBeVisible();

    // Leave the account page first: signing out here would remember /account for the next login.
    await page.goto('/');
    await page.getByRole('button', { name: 'Log out', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await login(page);
  });

  test('creates an event through the admin form', async ({ page }) => {
    await login(page);
    await page.goto('/admin/events/new');
    await expect(page.getByRole('heading', { name: 'New event' })).toBeVisible();
    await page.getByLabel(/^Name of the event/).fill('E2E Time Trial');
    await page.getByLabel(/^Date of the event/).fill('2026-12-20');
    await page.getByLabel(/^Location/).fill('Test track');
    await page.getByLabel(/^Registration deadline/).fill('2026-12-19T12:00');
    await page.getByLabel(/^Start interval/).fill('30');
    await page.getByLabel(/^Open registration now/).check();
    await page.getByRole('button', { name: 'Create event' }).click();
    await expect(page).toHaveURL(/\/admin\/events\/[^/]+\/settings$/);
    eventId = new URL(page.url()).pathname.split('/')[3] ?? '';
    expect(eventId).not.toBe('');
    await expect(page.getByRole('link', { name: 'Open timekeeping' })).toBeVisible();
  });

  test('lists the event on the home page with a timekeeping link', async ({ page }) => {
    await login(page);
    await page.goto('/');
    // Scope by this run's event: a reused local server may list an older event of the same name.
    const item = page
      .getByRole('listitem')
      .filter({ has: page.locator(`a[href="/events/${eventId}/timekeeping"]`) });
    await expect(item.getByRole('link', { name: 'Timekeeping' })).toHaveAttribute(
      'href',
      `/events/${eventId}/timekeeping`,
    );
    await expect(item.getByRole('link', { name: 'Manage' })).toBeVisible();
  });

  test('registers a participant through the public form', async ({ page }) => {
    await page.goto(`/events/${eventId}/register`);
    await expect(page.getByRole('heading', { name: 'Event registration' })).toBeVisible();
    await page.getByLabel(/^First name/).fill('Ada');
    await page.getByLabel(/^Last name/).fill('Example');
    await page.getByLabel(/^Date of birth/).fill('1990-04-12');
    await page.getByLabel(/^Gender/).selectOption('female');
    await page.getByLabel(/^Email address or phone number/).fill('ada@example.org');
    await page.getByLabel(/^I have read the privacy notice/).check();
    await page.getByRole('button', { name: 'Submit registration' }).click();
    await expect(page.getByText('Registration received')).toBeVisible();
  });

  test('generates a start list, records times and publishes the results', async ({ page }) => {
    await login(page);
    await page.goto(`/admin/events/${eventId}/start-list`);
    await page.getByLabel(/^First start time/).fill('2026-12-20T10:00');
    await page.getByRole('button', { name: 'Generate start list' }).click();
    await expect(page.getByText(/start list was completed/)).toBeVisible();

    await page.goto(`/events/${eventId}/timekeeping`);
    await page.getByLabel(/^Station name/).fill('Finish');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByLabel(/^Start number/).fill('1');
    await page.getByRole('button', { name: 'Record start' }).click();
    // The field is cleared after a record, so enter the number again for the finish.
    await page.getByLabel(/^Start number/).fill('1');
    await page.getByRole('button', { name: 'Record finish' }).click();
    // The queue uploads in the background; publish only after both records reached the server.
    await expect
      .poll(async () => {
        const response = await page.request.get(`/api/events/${eventId}/time-records`);
        const body = (await response.json()) as { records: unknown[] };
        return body.records.length;
      })
      .toBe(2);

    await page.goto(`/admin/events/${eventId}/results`);
    await page.getByRole('button', { name: 'Publish results' }).click();
    await expect(page.getByText('The results are now published.')).toBeVisible();

    await page.goto(`/events/${eventId}/results`);
    await expect(page.getByRole('heading', { name: /Results: E2E Time Trial/ })).toBeVisible();
    await expect(page.getByRole('rowheader', { name: 'Ada Example' })).toBeVisible();

    // The venue scoreboard shows the same published ranking in big type (roadmap 2.6).
    await page.goto(`/events/${eventId}/scoreboard`);
    await expect(page.getByRole('heading', { name: 'Live: E2E Time Trial' })).toBeVisible();
    await expect(page.getByRole('rowheader', { name: 'Ada Example' })).toBeVisible();
    await expect(page.getByText('Live', { exact: true })).toBeVisible();
  });

  test('looks up the published result by start number and birth year, without leaking it on a wrong year', async ({
    page,
  }) => {
    // The QR code on a certificate opens this page with the start number already filled in.
    await page.goto(`/events/${eventId}/lookup?startNumber=1`);
    await expect(page.getByRole('heading', { name: 'Look up your result' })).toBeVisible();
    await expect(page.getByLabel(/^Start number/)).toHaveValue('1');

    // A wrong birth year gets the generic not-found text and does not reveal the result.
    await page.getByLabel(/^Year of birth/).fill('1991');
    await page.getByRole('button', { name: 'Look up' }).click();
    await expect(page.getByText(/No result was found for this start number/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ada Example' })).toHaveCount(0);

    // The participant's own year (1990, from the registration above) reveals rank and time.
    await page.getByLabel(/^Year of birth/).fill('1990');
    await page.getByRole('button', { name: 'Look up' }).click();
    await expect(page.getByRole('heading', { name: 'Ada Example' })).toBeVisible();
    const result = page.locator('.lookup__result');
    await expect(result).toContainText('Overall rank');
    await expect(result).toContainText('Time');
  });

  test('does not scroll horizontally at 360 px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});

/**
 * Accessibility in the real browser (roadmap 6.1): axe with applied styles and colour contrast,
 * touch target sizes, focus rings and outdoor mode, which jsdom cannot check. The smoke chain
 * above already created the event with a registration, times and published results.
 */
test.describe('accessibility in the browser', () => {
  test('axe finds no violations on the public pages', async ({ page }) => {
    await page.goto('/');
    await expectNoAxeViolations(page, 'landing page');
    await page.goto('/login');
    await expectNoAxeViolations(page, 'login page');
    const id = await resolveEventId(page, eventId);
    await page.goto(`/events/${id}/register`);
    await expect(page.getByRole('heading', { name: 'Event registration' })).toBeVisible();
    await expectNoAxeViolations(page, 'registration form');
    await page.goto(`/events/${id}/results`);
    await expect(page.getByRole('heading', { name: /Results: E2E Time Trial/ })).toBeVisible();
    await expectNoAxeViolations(page, 'public results');
  });

  test('axe finds no violations on the signed-in pages', async ({ page }) => {
    await login(page);
    const id = await resolveEventId(page, eventId);
    const pages = [
      '/admin',
      '/account',
      '/admin/audit',
      `/admin/events/${id}/settings`,
      `/admin/events/${id}/start-list`,
      `/admin/events/${id}/results`,
    ];
    for (const path of pages) {
      await page.goto(path);
      await expect(page.locator('main')).toBeVisible();
      await expectNoAxeViolations(page, path);
    }
  });

  test('axe finds no violations in the dark scheme', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('combobox', { name: 'Theme' }).selectOption('dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await waitForThemeToSettle(page);
    await expectNoAxeViolations(page, 'landing page (dark)');
    await login(page);
    const id = await resolveEventId(page, eventId);
    await page.goto(`/events/${id}/results`);
    await expectNoAxeViolations(page, 'public results (dark)');
    await openTimekeeping(page, id);
    await expectNoAxeViolations(page, 'timekeeping (dark)');
  });

  test('axe finds no violations in the timekeeping view, also in outdoor mode', async ({
    page,
  }) => {
    await login(page);
    await openTimekeeping(page, await resolveEventId(page, eventId));
    await expectNoAxeViolations(page, 'timekeeping');
    const outdoor = page.getByRole('checkbox', { name: /Outdoor mode/ });
    await outdoor.check();
    await expect(page.locator('html')).toHaveAttribute('data-outdoor', 'true');
    await waitForThemeToSettle(page);
    await expectNoAxeViolations(page, 'timekeeping (outdoor mode)');
    await outdoor.uncheck();
    await expect(page.locator('html')).not.toHaveAttribute('data-outdoor', 'true');
  });

  test('keeps touch targets at least 44 x 44 px at 360 px and 200 % text', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await login(page);
    await openTimekeeping(page, await resolveEventId(page, eventId));
    const targets = [
      page.getByRole('button', { name: 'Record start' }),
      page.getByRole('button', { name: 'Record finish' }),
      page.locator('.timekeeping-type__option').first(),
      page.locator('.timekeeping-type__option').last(),
    ];
    // The timekeeping view is the densest screen: clock, input, buttons and record list.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    for (const textSize of ['100 %', '200 %']) {
      if (textSize === '200 %') {
        await addStyleTagAllowingCsp(page, 'html { font-size: 200% !important; }');
      }
      for (const target of targets) {
        const box = await target.boundingBox();
        expect(box, `target at ${textSize} text`).not.toBeNull();
        expect(box?.width ?? 0, `width at ${textSize} text`).toBeGreaterThanOrEqual(44);
        expect(box?.height ?? 0, `height at ${textSize} text`).toBeGreaterThanOrEqual(44);
      }
    }
  });

  test('shows a visible focus ring on every keyboard stop', async ({ page }) => {
    await login(page);
    await openTimekeeping(page, await resolveEventId(page, eventId));
    const stops: Array<{ element: string; outline: string; width: number }> = [];
    for (let i = 0; i < 30; i += 1) {
      await page.keyboard.press('Tab');
      const stop = await page.evaluate(() => {
        const active = document.activeElement;
        if (!(active instanceof HTMLElement) || active === document.body) return null;
        // The type switch draws the ring on the option label, not on the radio input.
        const ring =
          active instanceof HTMLInputElement && active.type === 'radio'
            ? (active.closest('label') ?? active)
            : active;
        const style = getComputedStyle(ring);
        return {
          element: `${active.tagName.toLowerCase()}${active.textContent === null ? '' : ` "${active.textContent.trim().slice(0, 30)}"`}`,
          isMain: active.tagName === 'MAIN',
          outline: style.outlineStyle,
          width: Number.parseFloat(style.outlineWidth),
        };
      });
      if (stop === null || stop.isMain) continue;
      stops.push(stop);
    }
    expect(stops.length).toBeGreaterThan(10);
    expect(stops.filter((stop) => stop.outline === 'none' || stop.width < 2)).toEqual([]);
  });
});
