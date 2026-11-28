/**
 * Helpers for the tests of the organizer backend: sample data in the shapes of the API, a fake
 * session, and a render function that mounts the whole backend at a route.
 */
import type { RenderResult } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import type { Api, EventView, PublicUser, RegistrationView, Role } from '../../../api';
import { renderWithProviders } from '../../../test/render';
import { createFakeApi, type FakeHandler, type FakeResponse } from '../../../test/fake-api';
import AdminPage from '../AdminPage';

export function makeUser(overrides: Partial<PublicUser> = {}): PublicUser {
  return {
    id: 'u1',
    email: 'olivia@example.org',
    displayName: 'Olivia Organizer',
    roles: ['organizer'],
    active: true,
    failedLoginCount: 0,
    createdAt: 0,
    ...overrides,
  };
}

/** The answers of `/api/setup/status` and `/api/auth/me` for a signed-in user. */
export function sessionHandlers(roles: Role[] = ['organizer']): Record<string, FakeHandler> {
  return {
    'GET /api/setup/status': { body: { setupRequired: false } },
    'GET /api/auth/me': { body: { user: makeUser({ roles }), eventGrants: [] } },
  };
}

export function makeEvent(overrides: Partial<EventView> = {}): EventView {
  return {
    id: 'e1',
    ownerId: 'u1',
    name: 'Zeitfahren Testhausen',
    date: '2027-05-15',
    location: 'Testhausen',
    registrationDeadline: new Date(2027, 4, 10, 18, 0).getTime(),
    registrationOpen: true,
    type: 'individual_time_trial',
    ageBasis: 'event_date',
    timeResolution: 'milliseconds',
    syncThresholdMs: 100,
    certificatesEnabled: true,
    resultsPublished: false,
    emailConfirmationEnabled: false,
    privacyNotice: 'Wir verwenden Ihre Daten nur für diese Veranstaltung.',
    hasAccessPassword: false,
    registrationCount: 3,
    unassignedCount: 0,
    ...overrides,
  };
}

export function makeRegistration(
  id: string,
  overrides: Partial<RegistrationView> = {},
): RegistrationView {
  return {
    id,
    eventId: 'e1',
    firstName: 'Anna',
    lastName: 'Muster',
    birthDate: '1990-04-12',
    gender: 'female',
    contact: 'anna@example.org',
    assignmentStatus: 'assigned',
    ageGroupId: 'g1',
    participationStatus: 'ok',
    anonymized: false,
    createdAt: 1,
    ...overrides,
  };
}

export const AGE_GROUPS = [
  { id: 'g1', eventId: 'e1', name: 'W 30-39', genderFilter: 'female', minValue: 30, maxValue: 39 },
  { id: 'g2', eventId: 'e1', name: 'M 30-39', genderFilter: 'male', minValue: 30, maxValue: 39 },
] as const;

/** An answer of the fake server for an `ApiError` of the server. */
export function failure(
  status: number,
  error: string,
  extra: Record<string, unknown> = {},
): FakeResponse {
  return { status, body: { error, message: `server: ${error}`, ...extra } };
}

/** Renders the backend at `route` (for example `/admin/events/e1/registrations`). */
export function renderAdmin(
  route: string,
  handlers: Record<string, FakeHandler>,
  { roles = ['organizer'], locale = 'de' }: { roles?: Role[]; locale?: string } = {},
): RenderResult & { api: Api; calls: ReturnType<typeof createFakeApi>['calls'] } {
  const { api, calls } = createFakeApi({ ...sessionHandlers(roles), ...handlers });
  const view = renderWithProviders(
    <Routes>
      <Route path="/admin/*" element={<AdminPage />} />
    </Routes>,
    { route, api, withAuth: true, locale },
  );
  return { ...view, api, calls };
}
