import { act, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ApiClient, ApiProvider, createApi, type Api } from '../api';
import { I18nProvider } from '../i18n';
import { createFakeApi, type FakeHandler } from '../test/fake-api';
import { AuthProvider, useAuth, type AuthContextValue } from './AuthProvider';
import { readSessionCache } from './session-cache';
import { isSafeInternalPath, postLoginPath } from './redirect';

const me = (roles: string[], eventGrants: string[] = []) => ({
  user: {
    id: 'u1',
    email: 'a@example.org',
    displayName: 'Alex',
    roles,
    active: true,
    failedLoginCount: 0,
    createdAt: 1,
  },
  eventGrants,
});
const notSignedIn: FakeHandler = {
  status: 401,
  body: { error: 'unauthorized', message: 'Authentication required.' },
};
const noSetup: FakeHandler = { body: { setupRequired: false } };

function mount(api: Api) {
  let auth: AuthContextValue | undefined;
  function Probe() {
    auth = useAuth();
    return (
      <p>
        {auth.status}|{auth.user?.displayName ?? 'nobody'}|setup:{String(auth.setupRequired)}
        |offline:
        {String(auth.offline)}
      </p>
    );
  }
  const { unmount } = render(
    <I18nProvider initialLocale="de">
      <ApiProvider api={api}>
        <AuthProvider>
          <Probe />
        </AuthProvider>
      </ApiProvider>
    </I18nProvider>,
  );
  return { auth: () => auth as AuthContextValue, unmount };
}

describe('AuthProvider', () => {
  it('asks the server who is signed in', async () => {
    const { api, calls } = createFakeApi({
      'GET /api/setup/status': noSetup,
      'GET /api/auth/me': { body: me(['organizer']) },
    });
    mount(api);
    expect(screen.getByText(/^loading/)).toBeTruthy();
    expect(await screen.findByText('ready|Alex|setup:false|offline:false')).toBeTruthy();
    expect(calls.map((c) => `${c.method} ${c.path}`).sort()).toEqual([
      'GET /api/auth/me',
      'GET /api/setup/status',
    ]);
  });

  it('knows an anonymous visitor', async () => {
    const { api } = createFakeApi({
      'GET /api/setup/status': noSetup,
      'GET /api/auth/me': notSignedIn,
    });
    mount(api);
    expect(await screen.findByText('ready|nobody|setup:false|offline:false')).toBeTruthy();
  });

  it('reports that the first administrator has to be created (Req 10.10)', async () => {
    const { api } = createFakeApi({
      'GET /api/setup/status': { body: { setupRequired: true } },
      'GET /api/auth/me': notSignedIn,
    });
    mount(api);
    expect(await screen.findByText('ready|nobody|setup:true|offline:false')).toBeTruthy();
  });

  describe('role helpers', () => {
    it('answer from the roles and grants of the user', async () => {
      const { api } = createFakeApi({
        'GET /api/setup/status': noSetup,
        'GET /api/auth/me': { body: me(['timekeeper'], ['e1']) },
      });
      const { auth } = mount(api);
      await screen.findByText(/^ready\|Alex/);
      expect(auth().hasRole('timekeeper')).toBe(true);
      expect(auth().hasRole('administrator')).toBe(false);
      expect(auth().hasAnyRole(['organizer', 'timekeeper'])).toBe(true);
      expect(auth().hasAnyRole(['organizer'])).toBe(false);
      // A timekeeper records only for the events they were granted (Req 10.8).
      expect(auth().can('timeRecord.record', 'e1')).toBe(true);
      expect(auth().can('timeRecord.record', 'e2')).toBe(false);
      expect(auth().can('event.create')).toBe(false);
    });

    it('give an administrator every action and nobody none', async () => {
      const { api } = createFakeApi({
        'GET /api/setup/status': noSetup,
        'GET /api/auth/me': { body: me(['administrator']) },
      });
      const { auth } = mount(api);
      await screen.findByText(/^ready\|Alex/);
      expect(auth().can('user.manage')).toBe(true);
      expect(auth().can('timeRecord.record', 'any-event')).toBe(true);
    });

    it('deny everything while signed out', async () => {
      const { api } = createFakeApi({
        'GET /api/setup/status': noSetup,
        'GET /api/auth/me': notSignedIn,
      });
      const { auth } = mount(api);
      await screen.findByText(/^ready\|nobody/);
      expect(auth().hasAnyRole(['administrator', 'organizer', 'timekeeper'])).toBe(false);
      expect(auth().can('timeRecord.view', 'e1')).toBe(false);
    });
  });

  it('logs in, loads the grants and logs out', async () => {
    let signedIn = false;
    const { api, calls } = createFakeApi({
      'GET /api/setup/status': noSetup,
      'GET /api/auth/me': () => (signedIn ? { body: me(['timekeeper'], ['e1']) } : notSignedIn),
      'POST /api/auth/login': () => {
        signedIn = true;
        return { body: { user: me([]).user } };
      },
      'POST /api/auth/logout': () => {
        signedIn = false;
        return {};
      },
    });
    const { auth } = mount(api);
    await screen.findByText(/^ready\|nobody/);

    await act(async () => {
      await auth().login('a@example.org', 'secret-pass');
    });
    expect(screen.getByText('ready|Alex|setup:false|offline:false')).toBeTruthy();
    expect(auth().can('timeRecord.record', 'e1')).toBe(true);
    expect(calls.find((c) => c.path === '/api/auth/login')?.body).toEqual({
      email: 'a@example.org',
      password: 'secret-pass',
    });

    await act(async () => {
      await auth().logout();
    });
    expect(screen.getByText(/^ready\|nobody/)).toBeTruthy();
    expect(readSessionCache()).toBeUndefined();
  });

  it('keeps the visitor signed out after a failed login and passes the error on', async () => {
    const { api } = createFakeApi({
      'GET /api/setup/status': noSetup,
      'GET /api/auth/me': notSignedIn,
      'POST /api/auth/login': {
        status: 401,
        body: { error: 'invalid_credentials', message: 'Invalid email or password.' },
      },
    });
    const { auth } = mount(api);
    await screen.findByText(/^ready\|nobody/);
    await expect(
      act(async () => {
        await auth().login('a@example.org', 'wrong');
      }),
    ).rejects.toMatchObject({ code: 'invalid_credentials', status: 401 });
    expect(screen.getByText(/^ready\|nobody/)).toBeTruthy();
  });

  it('shows the app as signed out when the server ends the session', async () => {
    let expired = false;
    const { api } = createFakeApi({
      'GET /api/setup/status': noSetup,
      'GET /api/auth/me': { body: me(['organizer']) },
      'GET /api/events': () => (expired ? notSignedIn : { body: { events: [] } }),
    });
    mount(api);
    await screen.findByText(/^ready\|Alex/);
    expired = true;
    await act(async () => {
      await api.events.list().catch(() => undefined);
    });
    expect(screen.getByText(/^ready\|nobody/)).toBeTruthy();
  });

  describe('without a network (Req 6.4)', () => {
    const offlineApi = () =>
      createApi(new ApiClient({ fetch: () => Promise.reject(new TypeError('Failed to fetch')) }));

    it('starts with the session last seen on this device', async () => {
      const online = createFakeApi({
        'GET /api/setup/status': noSetup,
        'GET /api/auth/me': { body: me(['timekeeper'], ['e1']) },
      }).api;
      const first = mount(online);
      await screen.findByText(/^ready\|Alex/);
      expect(first.auth().eventGrants).toEqual(['e1']);
      first.unmount();

      const { auth } = mount(offlineApi());
      expect(await screen.findByText('ready|Alex|setup:false|offline:true')).toBeTruthy();
      expect(auth().can('timeRecord.record', 'e1')).toBe(true);
    });

    it('treats a device that has never been signed in as signed out', async () => {
      mount(offlineApi());
      expect(await screen.findByText('ready|nobody|setup:false|offline:true')).toBeTruthy();
    });

    it('forgets the stored session when the server says it ended', async () => {
      const online = createFakeApi({
        'GET /api/setup/status': noSetup,
        'GET /api/auth/me': { body: me(['organizer']) },
      }).api;
      const first = mount(online);
      await screen.findByText(/^ready\|Alex/);
      expect(readSessionCache()?.user.displayName).toBe('Alex');
      first.unmount();

      mount(
        createFakeApi({ 'GET /api/setup/status': noSetup, 'GET /api/auth/me': notSignedIn }).api,
      );
      await waitFor(() => {
        expect(readSessionCache()).toBeUndefined();
      });
    });
  });
});

describe('post-login redirect', () => {
  it('goes back to the page the visitor wanted', () => {
    expect(postLoginPath({ from: '/admin/events?x=1' })).toBe('/admin/events?x=1');
  });

  it.each([
    undefined,
    null,
    {},
    { from: 42 },
    { from: '//evil.example' },
    { from: 'https://evil.example' },
    { from: '/\\evil' },
  ])('uses the fallback for %j (no open redirect)', (state) => {
    expect(postLoginPath(state, '/admin')).toBe('/admin');
  });

  it('accepts only paths inside the app', () => {
    expect(isSafeInternalPath('/events/e1/timekeeping')).toBe(true);
    expect(isSafeInternalPath('events')).toBe(false);
  });
});
