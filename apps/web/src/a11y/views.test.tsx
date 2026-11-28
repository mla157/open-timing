import { screen, within } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicEvent, PublicResultLine } from '../api';
import { makeEvent as makeAdminEvent, renderAdmin } from '../features/admin/lib/test-fixtures';
import LoginPage from '../features/login/LoginPage';
import RegistrationPage from '../features/registration/RegistrationPage';
import ResultsPage from '../features/results/ResultsPage';
import type { PublishedResults } from '../features/results/use-results';
import { SETTINGS_STORAGE_KEY } from '../features/timekeeping/settings';
import {
  MemorySettings,
  START_OF_DAY,
  installFakeEventSource,
  renderPage as renderTimekeeping,
  serverRecord,
} from '../features/timekeeping/test-fixtures';
import { setOutdoorMode } from '../theme/display-mode';
import { expectNoA11yViolations } from '../test/axe';
import { createFakeApi } from '../test/fake-api';
import { renderWithProviders } from '../test/render';

/**
 * axe on the key views, in the normal display and in outdoor mode (`<html data-outdoor="true">`),
 * in German and in English (Req 13.4, 17.8, 20). The views have their own accessibility tests in
 * their folders for the many states (errors, dialogs, filters). This file adds the matrix those
 * leave out: every key view in both display modes and both languages.
 *
 * jsdom applies no style sheet, so axe cannot see colours or sizes here; outdoor mode changes
 * what the DOM contains only where a view reacts to it. Contrast is computed from the tokens in
 * contrast.test.ts and sizes are checked in responsive.test.ts.
 */
const MODES = [
  { mode: 'normal display', outdoor: false },
  { mode: 'outdoor mode', outdoor: true },
] as const;
const LOCALES = ['de', 'en'] as const;

beforeEach(() => {
  installFakeEventSource();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** Fails when the test did not actually run in the mode it claims. */
function expectOutdoor(outdoor: boolean): void {
  expect(document.documentElement.getAttribute('data-outdoor')).toBe(outdoor ? 'true' : null);
}

const matrix = MODES.flatMap((m) => LOCALES.map((locale) => ({ ...m, locale })));

describe('timekeeping page, ready', () => {
  it.each(matrix)('has no violations in $locale, $mode', async ({ locale, outdoor }) => {
    // The page applies the setting of the device itself, as it does for a timekeeper.
    const settings = new MemorySettings();
    settings.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ outdoor, countdown: true }));
    const { container } = await renderTimekeeping({
      locale,
      settings,
      records: [
        serverRecord({ id: 's1', recordIdentifier: 'a', effectiveTimeMs: START_OF_DAY - 5000 }),
        serverRecord({
          id: 's2',
          recordIdentifier: 'b',
          effectiveTimeMs: START_OF_DAY - 6000,
          registrationId: 'r1',
          startNumber: 12,
        }),
      ],
    });
    await screen.findByRole('textbox', { name: /^(Startnummer|Start number)/ });
    await screen.findByRole('region', { name: /^(Zeiten|Times)$/ });
    expectOutdoor(outdoor);
    await expectNoA11yViolations(container);
  });
});

describe('results page', () => {
  const event: PublishedResults['event'] = {
    id: 'e1',
    name: 'City Time Trial',
    date: '2026-06-14',
    location: 'Bielefeld',
    timeResolution: 'hundredths',
    certificatesEnabled: true,
    abbreviateNames: false,
    hasAccessPassword: false,
  };
  const lines: PublicResultLine[] = [
    {
      registrationId: 'r1',
      rank: 1,
      ageGroupRank: 1,
      startNumber: 12,
      name: 'Anna Berg',
      ageGroupId: 'ag-w',
      ageGroup: 'W30',
      status: 'ok',
      elapsed: '12:34,56',
      certificateAvailable: true,
    },
    {
      registrationId: 'r2',
      startNumber: 3,
      name: 'Dirk Neu',
      ageGroupId: 'ag-m',
      ageGroup: 'M40',
      status: 'DNF',
      certificateAvailable: false,
    },
  ];

  it.each(matrix)('has no violations in $locale, $mode', async ({ locale, outdoor }) => {
    setOutdoorMode(outdoor);
    const published: PublishedResults = {
      state: 'published',
      event,
      locale,
      ageGroups: [
        { id: 'ag-w', name: 'W30' },
        { id: 'ag-m', name: 'M40' },
      ],
      results: lines,
    };
    const { api } = createFakeApi({ 'GET /api/public/events/e1/results': { body: published } });
    const { container } = renderWithProviders(
      <main>
        <Routes>
          <Route path="/events/:eventId/results" element={<ResultsPage />} />
        </Routes>
      </main>,
      { api, locale, route: '/events/e1/results' },
    );
    await screen.findByRole('table');
    expectOutdoor(outdoor);
    await expectNoA11yViolations(container);
  });
});

describe('registration form', () => {
  const event: PublicEvent = {
    id: 'e1',
    name: 'Frühjahrs-Zeitfahren',
    date: '2027-06-14',
    location: 'Musterstadt, Radweg 3',
    registrationDeadline: Date.UTC(2027, 5, 10, 16, 0),
    privacyNotice: 'Ihre Daten werden nur für diese Veranstaltung verwendet.',
    registration: { open: true },
  };

  it.each(matrix)('has no violations in $locale, $mode', async ({ locale, outdoor }) => {
    setOutdoorMode(outdoor);
    const { api } = createFakeApi({ 'GET /api/public/events/e1': { body: { event } } });
    const { container } = renderWithProviders(
      <main>
        <Routes>
          <Route path="/events/:eventId/register" element={<RegistrationPage />} />
        </Routes>
      </main>,
      { api, locale, route: '/events/e1/register' },
    );
    await screen.findByLabelText(/^(Vorname|First name)/);
    expectOutdoor(outdoor);
    await expectNoA11yViolations(container);
  });
});

describe('login', () => {
  it.each(matrix)('has no violations in $locale, $mode', async ({ locale, outdoor }) => {
    setOutdoorMode(outdoor);
    const { api } = createFakeApi({
      'GET /api/setup/status': { body: { setupRequired: false } },
      'GET /api/auth/me': {
        status: 401,
        body: { error: 'unauthorized', message: 'Authentication required.' },
      },
    });
    const { container } = renderWithProviders(
      <main>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
        </Routes>
      </main>,
      { api, locale, route: '/login', withAuth: true },
    );
    await screen.findByRole('heading', { level: 1, name: /^(Anmelden|Log in)$/ });
    await screen.findByLabelText(/^(Passwort|Password)/);
    expectOutdoor(outdoor);
    await expectNoA11yViolations(container);
  });
});

describe('admin pages', () => {
  const events = [
    makeAdminEvent({ id: 'e1', name: 'Frühjahrszeitfahren', date: '2027-04-10' }),
    makeAdminEvent({
      id: 'e2',
      name: 'Herbstzeitfahren',
      date: '2027-10-02',
      registrationOpen: false,
      resultsPublished: true,
      unassignedCount: 2,
    }),
  ];

  it.each(matrix)('has no violations in the event list in $locale, $mode', async (variant) => {
    setOutdoorMode(variant.outdoor);
    const { container } = renderAdmin(
      '/admin',
      { 'GET /api/events': { body: { events } } },
      { locale: variant.locale },
    );
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(2);
    expectOutdoor(variant.outdoor);
    await expectNoA11yViolations(container);
  });

  it.each(matrix)('has no violations in the event form in $locale, $mode', async (variant) => {
    setOutdoorMode(variant.outdoor);
    const { container } = renderAdmin('/admin/events/new', {}, { locale: variant.locale });
    await screen.findByRole('heading', { level: 1 });
    await screen.findByRole('textbox', { name: /^(Name|Veranstaltungsname|Event name)/ });
    expectOutdoor(variant.outdoor);
    await expectNoA11yViolations(container);
  });
});
