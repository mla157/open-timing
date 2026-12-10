import { expect, type Page } from '@playwright/test';

/** The administrator every spec signs in with, created by the first spec on a fresh instance. */
export const ADMIN = {
  email: 'admin@example.org',
  name: 'E2E Admin',
  password: 'e2e password 123',
};

/** Signs in through the login form. Assumes the first administrator exists. */
export async function login(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel(/^Email address/).fill(ADMIN.email);
  await page.getByLabel(/^Password/).fill(ADMIN.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

/**
 * Signs in, creating the first administrator when the instance is still fresh. All spec files
 * share one server and database per run, so whichever file runs first sets the instance up and
 * the others only log in. This keeps the specs independent of the file order.
 */
export async function ensureAdmin(page: Page): Promise<void> {
  const response = await page.request.get('/api/setup/status');
  const status = (await response.json()) as { setupRequired?: boolean };
  if (status.setupRequired !== true) {
    await login(page);
    return;
  }
  await page.goto('/setup');
  await page.getByLabel(/^Your name/).fill(ADMIN.name);
  await page.getByLabel(/^Email address/).fill(ADMIN.email);
  await page.getByLabel(/^Password/).fill(ADMIN.password);
  await page.getByLabel(/^Repeat the password/).fill(ADMIN.password);
  await page.getByRole('button', { name: 'Create administrator' }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

/**
 * Opens the timekeeping view of an event and waits until it is ready. A fresh browser context
 * has no station name yet, so the prompt is filled in first.
 */
export async function openTimekeeping(page: Page, eventId: string): Promise<void> {
  await page.goto(`/events/${eventId}/timekeeping`);
  const station = page.getByLabel(/^Station name/);
  const recordFinish = page.getByRole('button', { name: 'Record finish' });
  await expect(station.or(recordFinish)).toBeVisible({ timeout: 15_000 });
  if (await station.isVisible()) {
    await station.fill('Finish');
    await page.getByRole('button', { name: 'Save' }).click();
  }
  await expect(recordFinish).toBeVisible();
}
