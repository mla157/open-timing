import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiClient, createApi, type PublicEvent } from '../../api';
import { LanguageSwitcher } from '../../i18n';
import { expectNoA11yViolations } from '../../test/axe';
import {
  createFakeApi,
  type FakeHandler,
  type FakeRequest,
  type FakeResponse,
} from '../../test/fake-api';
import { renderWithProviders } from '../../test/render';
import { readSource } from '../../test/read-source';
import { cacheEvent, loadQueue } from './offline';
import RegistrationPage from './RegistrationPage';

const EVENT: PublicEvent = {
  id: 'e1',
  name: 'Frühjahrs-Zeitfahren',
  date: '2025-06-14',
  location: 'Musterstadt, Radweg 3',
  registrationDeadline: Date.UTC(2025, 5, 10, 16, 0),
  privacyNotice:
    'Ihre Daten werden nur für diese Veranstaltung verwendet.\nSie können die Löschung verlangen.',
  registration: { open: true },
};

const eventAnswer = (event: Partial<PublicEvent> = {}): FakeResponse => ({
  body: { event: { ...EVENT, ...event } },
});

const REGISTER = 'POST /api/public/events/e1/registrations';
const RECEIPT: FakeHandler = {
  status: 201,
  body: { registrationId: 'r1', assignmentStatus: 'assigned', ageGroupName: 'Herren 30' },
};

const page = (
  <>
    <LanguageSwitcher />
    <Routes>
      <Route path="/events/:eventId/register" element={<RegistrationPage />} />
    </Routes>
  </>
);

function renderPage(handlers: Record<string, FakeHandler> = {}, locale = 'de') {
  const fake = createFakeApi({ 'GET /api/public/events/e1': eventAnswer(), ...handlers });
  const view = renderWithProviders(page, { api: fake.api, route: '/events/e1/register', locale });
  return { ...view, calls: fake.calls };
}

/** An API whose answer to the registration the test controls (network failure, slow answer). */
function renderWithRegister(register: (body: unknown) => Promise<Response>) {
  const posts: unknown[] = [];
  const fetchImpl: typeof fetch = (input, init) => {
    if ((init?.method ?? 'GET') === 'GET') {
      return Promise.resolve(
        new Response(JSON.stringify({ event: EVENT }), {
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }
    const body: unknown = JSON.parse(String(init?.body));
    posts.push(body);
    return register(body);
  };
  const api = createApi(new ApiClient({ fetch: fetchImpl }));
  const view = renderWithProviders(page, { api, route: '/events/e1/register' });
  return { ...view, posts };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

const posts = (calls: FakeRequest[]) => calls.filter((c) => c.method === 'POST');

const firstName = () => screen.getByLabelText(/^Vorname/);
const lastName = () => screen.getByLabelText(/^Nachname/);
const birthDate = () => screen.getByLabelText(/^Geburtsdatum/);
const gender = () => screen.getByLabelText(/^Geschlecht/);
const contact = () => screen.getByLabelText(/^E-Mail-Adresse oder Telefonnummer/);
const consent = () => screen.getByRole('checkbox', { name: /Datenschutzhinweis gelesen/ });
const submitButton = () => screen.getByRole('button', { name: 'Anmeldung absenden' });

async function waitForForm() {
  await screen.findByLabelText(/^Vorname/);
}

interface Entries {
  firstName: string;
  lastName: string;
  birthDate: string;
  gender: string;
  contact: string;
  consent: boolean;
}
const ANNA: Entries = {
  firstName: 'Anna',
  lastName: 'Schneider',
  birthDate: '1990-05-17',
  gender: 'female',
  contact: 'anna@example.org',
  consent: true,
};

async function fill(user: UserEvent, entries: Partial<Entries> = {}) {
  const e = { ...ANNA, ...entries };
  if (e.firstName !== '') await user.type(firstName(), e.firstName);
  if (e.lastName !== '') await user.type(lastName(), e.lastName);
  if (e.birthDate !== '') await user.type(birthDate(), e.birthDate);
  if (e.gender !== '') await user.selectOptions(gender(), e.gender);
  if (e.contact !== '') await user.type(contact(), e.contact);
  if (e.consent) await user.click(consent());
}

const summary = () => screen.getByRole('alert');
const isInvalid = (element: HTMLElement) => element.getAttribute('aria-invalid') === 'true';

/** The texts an `aria-describedby` attribute points to. */
function describedBy(element: HTMLElement): string {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
}

describe('the form (Req 1.1, 12.3)', () => {
  it('shows the event and an empty form without a login', async () => {
    const { calls } = renderPage();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Anmeldung zur Veranstaltung' }),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Frühjahrs-Zeitfahren' })).toBeTruthy();
    // Dates follow the language of the page (Req 13.5).
    expect(screen.getByText('Samstag, 14. Juni 2025')).toBeTruthy();
    expect(screen.getByText('Musterstadt, Radweg 3')).toBeTruthy();
    expect(screen.getByText('Anmeldeschluss')).toBeTruthy();

    for (const control of [firstName(), lastName(), birthDate(), contact()]) {
      expect((control as HTMLInputElement).value).toBe('');
      expect((control as HTMLInputElement).required).toBe(true);
    }
    expect(birthDate().getAttribute('type')).toBe('date');
    expect(
      within(gender())
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Bitte wählen', 'männlich', 'weiblich']);
    await waitFor(() => expect(document.title).toContain('Anmeldung zur Veranstaltung'));
    expect(submitButton().hasAttribute('disabled')).toBe(false);
    // Only the event was asked for: no session, no account.
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /api/public/events/e1']);
  });

  it('shows the privacy notice of the event before an unchecked consent (Req 12.3)', async () => {
    renderPage();
    await waitForForm();
    expect(screen.getByRole('heading', { level: 2, name: 'Datenschutzhinweis' })).toBeTruthy();
    expect(
      screen.getByText(/Ihre Daten werden nur für diese Veranstaltung verwendet/),
    ).toBeTruthy();
    expect(screen.getByText(/Sie können die Löschung verlangen/)).toBeTruthy();
    const box = consent() as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(box.required).toBe(true);
    // The notice comes before the consent and the button in reading order.
    const notice = screen.getByText(/Ihre Daten werden nur/);
    expect(notice.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      box.compareDocumentPosition(submitButton()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('names what is stored when the organizer wrote no privacy notice', async () => {
    renderPage({ 'GET /api/public/events/e1': eventAnswer({ privacyNotice: '  ' }) });
    await waitForForm();
    expect(screen.getByText(/keinen eigenen Datenschutzhinweis hinterlegt/)).toBeTruthy();
    expect((consent() as HTMLInputElement).checked).toBe(false);
  });

  it('is in English for an English visitor', async () => {
    renderPage({}, 'en');
    await screen.findByLabelText(/^First name/);
    expect(screen.getByRole('heading', { level: 1, name: 'Event registration' })).toBeTruthy();
    expect(screen.getByText('Saturday, June 14, 2025')).toBeTruthy();
    expect(screen.getByLabelText(/^Date of birth/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Submit registration' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: /I have read the privacy notice/ })).toBeTruthy();
  });
});

describe('when registration is closed (Req 1.6)', () => {
  it.each([
    [{ open: false, reason: 'deadline_passed' as const }, /Die Anmeldefrist ist am .+ abgelaufen/],
    [
      { open: false, reason: 'limit_reached' as const },
      /Höchstzahl der Teilnehmenden ist erreicht/,
    ],
    [{ open: false, reason: 'closed' as const }, /Veranstalter hat die Anmeldung .* geschlossen/],
    [{ open: false }, /Veranstalter hat die Anmeldung .* geschlossen/],
  ])('shows a message for %j and hides the form', async (registration, message) => {
    renderPage({ 'GET /api/public/events/e1': eventAnswer({ registration }) });
    expect(await screen.findByText('Die Anmeldung ist geschlossen')).toBeTruthy();
    expect(screen.getByText(message)).toBeTruthy();
    // The event stays visible; nothing to fill in or send.
    expect(screen.getByRole('heading', { level: 2, name: 'Frühjahrs-Zeitfahren' })).toBeTruthy();
    expect(screen.queryByLabelText(/^Vorname/)).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Anmeldung absenden' })).toBeNull();
    expect(document.querySelector('form')).toBeNull();
  });

  it('shows the closing time in the language of the page', async () => {
    renderPage(
      {
        'GET /api/public/events/e1': eventAnswer({
          registration: { open: false, reason: 'deadline_passed' },
        }),
      },
      'en',
    );
    expect(await screen.findByText('Registration is closed')).toBeTruthy();
    expect(screen.getByText(/The registration deadline passed on .*2025/)).toBeTruthy();
  });

  it('says so when the event does not exist, and shows no form', async () => {
    renderPage({
      'GET /api/public/events/e1': {
        status: 404,
        body: { error: 'not_found', message: 'Event not found.' },
      },
    });
    expect(await screen.findByText('Veranstaltung nicht gefunden')).toBeTruthy();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Anmeldung zur Veranstaltung' }),
    ).toBeTruthy();
    expect(screen.queryByLabelText(/^Vorname/)).toBeNull();
    expect(document.querySelector('form')).toBeNull();
  });

  it('offers a retry when the event cannot be loaded', async () => {
    let attempts = 0;
    renderPage({
      'GET /api/public/events/e1': () =>
        ++attempts === 1
          ? {
              status: 500,
              body: { error: 'internal_error', message: 'An internal error occurred.' },
            }
          : eventAnswer(),
    });
    expect(await screen.findByText('Die Veranstaltung konnte nicht geladen werden')).toBeTruthy();
    expect(document.querySelector('form')).toBeNull();
    await userEvent
      .setup({ delay: null })
      .click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    await waitForForm();
    expect(attempts).toBe(2);
  });
});

describe('checks in the browser (Req 1.3)', () => {
  it('names every invalid field, focuses the summary and sends nothing', async () => {
    const { calls } = renderPage();
    await waitForForm();
    await userEvent.setup({ delay: null }).click(submitButton());

    const list = summary();
    expect(document.activeElement).toBe(list);
    expect(
      within(list).getByRole('heading', { name: 'Bitte korrigieren Sie die folgenden Eingaben' }),
    ).toBeTruthy();
    const expected: [string, () => HTMLElement][] = [
      ['Geben Sie Ihren Vornamen ein.', firstName],
      ['Geben Sie Ihren Nachnamen ein.', lastName],
      ['Geben Sie Ihr Geburtsdatum ein.', birthDate],
      ['Wählen Sie Ihr Geschlecht aus.', gender],
      ['Geben Sie Ihre E-Mail-Adresse oder Telefonnummer ein.', contact],
      ['Stimmen Sie dem Datenschutzhinweis zu, um sich anzumelden.', consent],
    ];
    for (const [message, control] of expected) {
      expect(within(list).getByRole('link', { name: message })).toBeTruthy();
      // The same message sits at the input and is read with it (WCAG 3.3.1).
      expect(isInvalid(control())).toBe(true);
      expect(describedBy(control())).toContain(message);
    }
    expect(posts(calls)).toEqual([]);
  });

  it('moves focus to the input when its message in the summary is activated', async () => {
    renderPage();
    await waitForForm();
    const user = userEvent.setup({ delay: null });
    await user.click(submitButton());
    await user.click(
      within(summary()).getByRole('link', { name: 'Geben Sie Ihr Geburtsdatum ein.' }),
    );
    expect(document.activeElement).toBe(birthDate());
  });

  it('rejects blank names and over-long entries', async () => {
    const { calls } = renderPage();
    await waitForForm();
    const user = userEvent.setup({ delay: null });
    await fill(user, { firstName: '   ', lastName: '', consent: true });
    await user.click(lastName());
    await user.paste('b'.repeat(101));
    await user.click(submitButton());

    const list = summary();
    expect(within(list).getByRole('link', { name: 'Geben Sie Ihren Vornamen ein.' })).toBeTruthy();
    expect(
      within(list).getByRole('link', {
        name: 'Der Nachname darf höchstens 100 Zeichen lang sein.',
      }),
    ).toBeTruthy();
    expect(within(list).getAllByRole('link')).toHaveLength(2);
    expect(posts(calls)).toEqual([]);
  });

  it('is a date input that falls back to a text input spelled out as YYYY-MM-DD', async () => {
    renderPage();
    await waitForForm();
    // Browsers without date inputs show the same element as text. What they need is there:
    // the format as placeholder and hint, and the pattern.
    expect(birthDate().getAttribute('type')).toBe('date');
    expect(birthDate().getAttribute('placeholder')).toBe('JJJJ-MM-TT');
    expect(birthDate().getAttribute('pattern')).toBe('\\d{4}-\\d{2}-\\d{2}');
    expect(describedBy(birthDate())).toContain('im Format JJJJ-MM-TT ein, zum Beispiel 1985-03-27');
    expect(birthDate().getAttribute('autocomplete')).toBe('bday');
  });

  it('calls a date that was started but not finished invalid, not missing', async () => {
    const { calls } = renderPage();
    await waitForForm();
    // A date input holds no value while it is incomplete, but reports bad input.
    Object.defineProperty(birthDate(), 'validity', { value: { badInput: true } });
    await userEvent.setup({ delay: null }).click(submitButton());
    expect(
      within(summary()).getByRole('link', {
        name: 'Geben Sie ein gültiges Geburtsdatum im Format JJJJ-MM-TT ein, zum Beispiel 1985-03-27.',
      }),
    ).toBeTruthy();
    expect(posts(calls)).toEqual([]);
  });

  it('requires the explicit consent to the privacy notice (Req 12.3)', async () => {
    const { calls } = renderPage({ [REGISTER]: RECEIPT });
    await waitForForm();
    const user = userEvent.setup({ delay: null });
    await fill(user, { consent: false });
    await user.click(submitButton());

    expect(within(summary()).getAllByRole('link')).toHaveLength(1);
    expect(
      within(summary()).getByRole('link', {
        name: 'Stimmen Sie dem Datenschutzhinweis zu, um sich anzumelden.',
      }),
    ).toBeTruthy();
    expect(isInvalid(consent())).toBe(true);
    expect(posts(calls)).toEqual([]);

    await user.click(consent());
    await user.click(submitButton());
    await screen.findByText('Anmeldung eingegangen');
    expect(posts(calls)).toHaveLength(1);
  });

  it('shows the messages in the language chosen afterwards', async () => {
    renderPage();
    await waitForForm();
    const user = userEvent.setup({ delay: null });
    await user.click(submitButton());
    expect(screen.getAllByText('Geben Sie Ihren Vornamen ein.').length).toBeGreaterThan(0);

    await user.selectOptions(screen.getByLabelText('Sprache'), 'en');
    expect(screen.getAllByText('Enter your first name.').length).toBeGreaterThan(0);
    expect(screen.queryByText('Geben Sie Ihren Vornamen ein.')).toBeNull();
  });
});

describe('answers of the server', () => {
  it('maps field errors to the inputs, in the language of the page (Req 1.3)', async () => {
    const { calls } = renderPage({
      [REGISTER]: {
        status: 400,
        body: {
          error: 'validation_error',
          message: 'The request is invalid.',
          fields: [
            { field: 'birthDate', message: 'must match format "date"' },
            { field: 'contact', message: 'must NOT have fewer than 1 characters' },
          ],
        },
      },
    });
    await waitForForm();
    const user = userEvent.setup({ delay: null });
    await fill(user);
    await user.click(submitButton());

    await waitFor(() => {
      expect(document.activeElement).toBe(summary());
    });
    expect(isInvalid(birthDate())).toBe(true);
    expect(isInvalid(contact())).toBe(true);
    expect(isInvalid(firstName())).toBe(false);
    expect(describedBy(birthDate())).toContain(
      'Bitte prüfen Sie Ihre Eingabe im Feld „Geburtsdatum“.',
    );
    expect(
      within(summary()).getByRole('link', {
        name: 'Bitte prüfen Sie Ihre Eingabe im Feld „E-Mail-Adresse oder Telefonnummer“.',
      }),
    ).toBeTruthy();
    // The English text of the server is not shown.
    expect(screen.queryByText(/must match format/)).toBeNull();
    // The visitor keeps what was typed.
    expect((firstName() as HTMLInputElement).value).toBe('Anna');
    expect((consent() as HTMLInputElement).checked).toBe(true);
    expect(posts(calls)).toHaveLength(1);
  });

  it('shows a general message when the server names no known field', async () => {
    renderPage({
      [REGISTER]: {
        status: 400,
        body: {
          error: 'validation_error',
          message: 'The request is invalid.',
          fields: [{ field: '(body)', message: 'must be object' }],
        },
      },
    });
    await waitForForm();
    const user = userEvent.setup({ delay: null });
    await fill(user);
    await user.click(submitButton());
    const list = await screen.findByRole('alert');
    expect(within(list).getByText('Die Anmeldung konnte nicht gesendet werden')).toBeTruthy();
    expect(within(list).getByText('Bitte prüfen Sie Ihre Eingaben.')).toBeTruthy();
  });

  it('rejects a duplicate with a clear message and keeps the entries (Req 1.7)', async () => {
    const { calls } = renderPage({
      [REGISTER]: {
        status: 409,
        body: {
          error: 'duplicate_registration',
          message:
            'A registration with the same first name, last name and birth date already exists.',
        },
      },
    });
    await waitForForm();
    const user = userEvent.setup({ delay: null });
    await fill(user);
    await user.click(submitButton());

    const list = await screen.findByRole('alert');
    expect(document.activeElement).toBe(list);
    const link = within(list).getByRole('link', {
      name: /Für diesen Vornamen, Nachnamen und dieses Geburtsdatum gibt es bereits eine Anmeldung/,
    });
    expect(within(list).getByText('Die Anmeldung konnte nicht gesendet werden')).toBeTruthy();
    expect((lastName() as HTMLInputElement).value).toBe('Schneider');
    await user.click(link);
    expect(document.activeElement).toBe(firstName());
    expect(posts(calls)).toHaveLength(1);
    // Not a confirmation.
    expect(screen.queryByText('Anmeldung eingegangen')).toBeNull();
  });

  it.each([
    [{ 'Retry-After': '600' }, 'Bitte versuchen Sie es in 10 Minuten erneut.'],
    [{ 'Retry-After': '30' }, 'Bitte versuchen Sie es in 1 Minute erneut.'],
    [{}, 'Bitte versuchen Sie es in einigen Minuten erneut.'],
  ])('tells when to try again after too many requests (%j)', async (headers, hint) => {
    renderPage({
      [REGISTER]: {
        status: 429,
        headers,
        body: { error: 'too_many_requests', message: 'Too many registration attempts.' },
      },
    });
    await waitForForm();
    const user = userEvent.setup({ delay: null });
    await fill(user);
    await user.click(submitButton());

    const list = await screen.findByRole('alert');
    expect(
      within(list).getByText(`Von Ihrem Netzwerk wurden zu viele Anmeldungen gesendet. ${hint}`),
    ).toBeTruthy();
    expect(document.activeElement).toBe(list);
    // The form stays, filled in, so the visitor can try again.
    expect((firstName() as HTMLInputElement).value).toBe('Anna');
    expect(submitButton().hasAttribute('disabled')).toBe(false);
  });

  it('replaces the form with the closed message when registration closed meanwhile', async () => {
    renderPage({
      [REGISTER]: {
        status: 409,
        body: {
          error: 'registration_closed',
          message: 'Registration for this event is closed.',
          reason: 'limit_reached',
        },
      },
    });
    await waitForForm();
    const user = userEvent.setup({ delay: null });
    await fill(user);
    await user.click(submitButton());
    expect(await screen.findByText('Die Anmeldung ist geschlossen')).toBeTruthy();
    expect(screen.getByText(/Höchstzahl der Teilnehmenden/)).toBeTruthy();
    expect(document.querySelector('form')).toBeNull();
  });

  it('saves the registration on the device when the server cannot be reached', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { posts: sent } = renderWithRegister(() =>
      Promise.reject(new TypeError('Failed to fetch')),
    );
    await waitForForm();
    const user = userEvent.setup({ delay: null });
    await fill(user);
    await user.click(submitButton());
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Anmeldung gespeichert' }),
    ).toBeTruthy();
    expect(
      screen.getByText(/Die Anmeldung für „Frühjahrs-Zeitfahren“ ist auf diesem Gerät gespeichert/),
    ).toBeTruthy();
    expect(screen.getByText('1 gespeicherte Anmeldung wartet auf die Übertragung.')).toBeTruthy();
    expect(sent).toHaveLength(1);
    expect(loadQueue()).toHaveLength(1);
    onLine.mockRestore();
  });
});

describe('the offline registration desk (roadmap 6.4)', () => {
  it('shows the offline banner and the cached event page without a connection', async () => {
    cacheEvent(EVENT);
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const fetchImpl: typeof fetch = () => Promise.reject(new TypeError('Failed to fetch'));
    const api = createApi(new ApiClient({ fetch: fetchImpl }));
    renderWithProviders(page, { api, route: '/events/e1/register' });

    expect(
      await screen.findByText(
        'Keine Verbindung. Anmeldungen werden auf diesem Gerät gespeichert und gesendet, sobald die Verbindung wieder da ist.',
      ),
    ).toBeTruthy();
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Frühjahrs-Zeitfahren' }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Der Server ist nicht erreichbar. Angezeigt wird die zuletzt geladene Version der Veranstaltung.',
      ),
    ).toBeTruthy();
    onLine.mockRestore();
  });

  it('does not show the cached page when the server says the event is gone', async () => {
    cacheEvent(EVENT);
    renderPage({ 'GET /api/public/events/e1': { status: 404, body: { error: 'not_found' } } });
    expect(await screen.findByText('Veranstaltung nicht gefunden')).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 2, name: 'Frühjahrs-Zeitfahren' })).toBeNull();
  });

  it('sends the saved registrations when the connection returns', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    let connected = false;
    const { posts: sent } = renderWithRegister(() =>
      connected
        ? Promise.resolve(json(201, { registrationId: 'r1', assignmentStatus: 'assigned' }))
        : Promise.reject(new TypeError('Failed to fetch')),
    );
    await waitForForm();
    const user = userEvent.setup({ delay: null });
    await fill(user);
    await user.click(submitButton());
    await screen.findByRole('heading', { level: 2, name: 'Anmeldung gespeichert' });
    expect(loadQueue()).toHaveLength(1);

    connected = true;
    onLine.mockReturnValue(true);
    fireEvent(window, new Event('online'));
    expect(await screen.findByText('1 gespeicherte Anmeldung wurde übertragen.')).toBeTruthy();
    expect(loadQueue()).toHaveLength(0);
    expect(sent).toHaveLength(2);
    onLine.mockRestore();
  });
});

describe('a successful registration (Req 1.2, 1.5)', () => {
  it('sends the trimmed entries and confirms with the first name only', async () => {
    const { calls } = renderPage({
      [REGISTER]: { status: 201, body: { registrationId: 'r1', assignmentStatus: 'unassigned' } },
    });
    await waitForForm();
    const user = userEvent.setup({ delay: null });
    await fill(user, { firstName: ' Anna ', contact: ' anna@example.org ' });
    await user.click(submitButton());

    const heading = await screen.findByRole('heading', { level: 2, name: 'Anmeldung eingegangen' });
    expect(document.activeElement).toBe(heading);
    expect(
      screen.getByText('Danke, Anna! Ihre Anmeldung für „Frühjahrs-Zeitfahren“ ist eingegangen.'),
    ).toBeTruthy();
    expect(posts(calls).map((c) => c.body)).toEqual([
      {
        firstName: 'Anna',
        lastName: 'Schneider',
        birthDate: '1990-05-17',
        gender: 'female',
        contact: 'anna@example.org',
        consent: true,
      },
    ]);
    expect(posts(calls)[0]?.path).toBe('/api/public/events/e1/registrations');

    // The form and everything typed into it are gone; nothing but the first name is repeated.
    expect(document.querySelector('form')).toBeNull();
    const text = document.body.textContent ?? '';
    for (const secret of ['Schneider', 'anna@example.org', '1990', 'weiblich']) {
      expect(text).not.toContain(secret);
    }
    // A registration without age group looks like any other to the participant (Req 1.5).
    expect(text).not.toMatch(/nicht zugeordnet|unassigned|Altersklasse/i);
  });

  it('does not show the age group either', async () => {
    renderPage({ [REGISTER]: RECEIPT });
    await waitForForm();
    const user = userEvent.setup({ delay: null });
    await fill(user);
    await user.click(submitButton());
    await screen.findByText('Anmeldung eingegangen');
    expect(document.body.textContent).not.toContain('Herren 30');
  });

  it('lets the next person register', async () => {
    renderPage({ [REGISTER]: RECEIPT });
    await waitForForm();
    const user = userEvent.setup({ delay: null });
    await fill(user);
    await user.click(submitButton());
    await user.click(await screen.findByRole('button', { name: 'Weitere Person anmelden' }));

    expect((firstName() as HTMLInputElement).value).toBe('');
    expect((consent() as HTMLInputElement).checked).toBe(false);
    expect(document.activeElement).toBe(firstName());
  });

  it('disables the button while sending and sends once', async () => {
    let answer: (response: Response) => void = () => undefined;
    const { posts: sent } = renderWithRegister(
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    );
    await waitForForm();
    const user = userEvent.setup({ delay: null });
    await fill(user);
    await user.click(submitButton());

    const button = await screen.findByRole('button', { name: 'Anmeldung wird gesendet …' });
    expect(button.hasAttribute('disabled')).toBe(true);
    await user.click(button);
    // A second submit by other means (Enter in a field, a script) is held back as well.
    fireEvent.submit(document.querySelector('form') as HTMLFormElement);
    expect(sent).toHaveLength(1);

    answer(json(201, { registrationId: 'r1', assignmentStatus: 'assigned' }));
    await screen.findByText('Anmeldung eingegangen');
    expect(sent).toHaveLength(1);
  });

  it('can be sent again after a failure', async () => {
    let attempt = 0;
    const { calls } = renderPage({
      [REGISTER]: () =>
        ++attempt === 1
          ? {
              status: 500,
              body: { error: 'internal_error', message: 'An internal error occurred.' },
            }
          : RECEIPT,
    });
    await waitForForm();
    const user = userEvent.setup({ delay: null });
    await fill(user);
    await user.click(submitButton());
    expect(await screen.findByText('Die Anmeldung konnte nicht gesendet werden')).toBeTruthy();
    await user.click(submitButton());
    await screen.findByText('Anmeldung eingegangen');
    expect(posts(calls)).toHaveLength(2);
  });
});

describe('keyboard use (WCAG 2.1.1)', () => {
  it('reaches every control in reading order and operates it without a mouse', async () => {
    const { calls } = renderPage({ [REGISTER]: RECEIPT });
    await waitForForm();
    const user = userEvent.setup({ delay: null });

    const language = () => screen.getByLabelText('Sprache');
    for (const control of [
      language,
      firstName,
      lastName,
      birthDate,
      gender,
      contact,
      consent,
      submitButton,
    ]) {
      await user.tab();
      expect(document.activeElement).toBe(control());
    }

    // Back at the checkbox: Space checks it.
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(consent());
    await user.keyboard(' ');
    expect((consent() as HTMLInputElement).checked).toBe(true);

    // Enter on the button submits; the summary takes focus and its links are reachable.
    await user.tab();
    await user.keyboard('{Enter}');
    const list = summary();
    expect(document.activeElement).toBe(list);
    await user.tab();
    expect(document.activeElement).toBe(within(list).getAllByRole('link')[0]);
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(firstName());
    expect(posts(calls)).toEqual([]);
  });

  it('submits with Enter in a field', async () => {
    const { calls } = renderPage({ [REGISTER]: RECEIPT });
    await waitForForm();
    const user = userEvent.setup({ delay: null });
    await fill(user);
    await user.type(contact(), '{Enter}');
    await screen.findByText('Anmeldung eingegangen');
    expect(posts(calls)).toHaveLength(1);
  });
});

describe('accessibility (WCAG 2.1 AA, Req 13.4)', () => {
  it('has no violations in the empty form', async () => {
    const { container } = renderPage();
    await waitForForm();
    await expectNoA11yViolations(container);
  });

  it('has no violations with errors shown', async () => {
    const { container } = renderPage();
    await waitForForm();
    await userEvent.setup({ delay: null }).click(submitButton());
    expect(isInvalid(firstName())).toBe(true);
    await expectNoA11yViolations(container);
  });

  it('has no violations in English', async () => {
    const { container } = renderPage({}, 'en');
    await screen.findByLabelText(/^First name/);
    await expectNoA11yViolations(container);
  });

  it('has no violations in the closed, not found and confirmation states', async () => {
    const closed = renderPage({
      'GET /api/public/events/e1': eventAnswer({
        registration: { open: false, reason: 'limit_reached' },
      }),
    });
    await screen.findByText('Die Anmeldung ist geschlossen');
    await expectNoA11yViolations(closed.container);
    closed.unmount();

    const missing = renderPage({
      'GET /api/public/events/e1': {
        status: 404,
        body: { error: 'not_found', message: 'Event not found.' },
      },
    });
    await screen.findByText('Veranstaltung nicht gefunden');
    await expectNoA11yViolations(missing.container);
    missing.unmount();

    const done = renderPage({ [REGISTER]: RECEIPT });
    await waitForForm();
    const user = userEvent.setup({ delay: null });
    await fill(user);
    await user.click(submitButton());
    await screen.findByText('Anmeldung eingegangen');
    await expectNoA11yViolations(done.container);
  });
});

describe('layout at 360 px (Req 13.4)', () => {
  const css = readSource('features/registration/registration.css');

  it('uses only the tokens of the theme, so outdoor mode applies', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\b(rgb|hsl)a?\(/i);
  });

  it('has no fixed widths that could push the page wider than the screen', () => {
    expect(css).not.toMatch(/(^|[\s;{])(min-)?width:\s*\d+(\.\d+)?(px|rem|em)/m);
    expect(css).not.toMatch(/overflow-x:\s*(scroll|auto)/);
  });
});
