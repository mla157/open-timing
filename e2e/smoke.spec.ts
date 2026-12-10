import { test, expect, type Page } from '@playwright/test';

const ADMIN = {
  email: 'admin@example.org',
  name: 'E2E Admin',
  password: 'e2e password 123',
};

async function login(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel(/^Email address/).fill(ADMIN.email);
  await page.getByLabel(/^Password/).fill(ADMIN.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

/**
 * A browser-level smoke test of the flows that jsdom cannot check: the real setup form, the
 * session cookie, navigation, the account page and the responsive layout at 360 px.
 */
test.describe.serial('browser smoke', () => {
  let eventId = '';

  test('creates the first administrator on a fresh instance', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/setup$/);
    await expect(page.getByRole('heading', { name: 'First-run setup' })).toBeVisible();
    await page.getByLabel(/^Your name/).fill(ADMIN.name);
    await page.getByLabel(/^Email address/).fill(ADMIN.email);
    await page.getByLabel(/^Password/).fill(ADMIN.password);
    await page.getByLabel(/^Repeat the password/).fill(ADMIN.password);
    await page.getByRole('button', { name: 'Create administrator' }).click();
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
    const item = page.getByRole('listitem').filter({ hasText: 'E2E Time Trial' });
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
