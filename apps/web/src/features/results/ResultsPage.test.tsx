import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes, useLocation } from 'react-router';
import type { PublicResultLine } from '../../api';
import { createFormatters } from '../../i18n/format';
import { LanguageSwitcher } from '../../i18n';
import { expectNoA11yViolations } from '../../test/axe';
import {
  createFakeApi,
  type FakeHandler,
  type FakeRequest,
  type FakeResponse,
} from '../../test/fake-api';
import { renderWithProviders } from '../../test/render';
import ResultsPage from './ResultsPage';
import type { PublishedResults } from './use-results';

const RESULTS = 'GET /api/public/events/e1/results';
const ACCESS = 'POST /api/public/events/e1/access';
const CERTIFICATE = (id: string) => `POST /api/public/events/e1/certificates/${id}`;

const AGE_GROUPS = [
  { id: 'ag-m', name: 'M40' },
  { id: 'ag-w', name: 'W30' },
];

const EVENT: PublishedResults['event'] = {
  id: 'e1',
  name: 'City Time Trial',
  date: '2026-06-14',
  location: 'Bielefeld',
  timeResolution: 'hundredths',
  certificatesEnabled: true,
  abbreviateNames: false,
  hasAccessPassword: false,
};

/** Two tied winners (1, 1), then rank 3, then every kind of row without a rank. */
const LINES: PublicResultLine[] = [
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
    rank: 1,
    ageGroupRank: 1,
    startNumber: 7,
    name: 'Bernd Koch',
    ageGroupId: 'ag-m',
    ageGroup: 'M40',
    status: 'ok',
    elapsed: '12:34,56',
    certificateAvailable: true,
  },
  {
    registrationId: 'r3',
    rank: 3,
    ageGroupRank: 2,
    startNumber: 21,
    name: 'Carla Voss',
    ageGroupId: 'ag-w',
    ageGroup: 'W30',
    status: 'ok',
    elapsed: '13:01,20',
    certificateAvailable: true,
  },
  {
    registrationId: 'r4',
    startNumber: 3,
    name: 'Dirk Neu',
    ageGroupId: 'ag-m',
    ageGroup: 'M40',
    status: 'DNF',
    certificateAvailable: false,
  },
  {
    registrationId: 'r5',
    startNumber: 4,
    name: 'Eva Stein',
    ageGroupId: 'ag-w',
    ageGroup: 'W30',
    status: 'DNS',
    certificateAvailable: false,
  },
  {
    registrationId: 'r6',
    startNumber: 5,
    name: 'Finn Roth',
    ageGroupId: 'ag-m',
    ageGroup: 'M40',
    status: 'DSQ',
    certificateAvailable: false,
  },
  {
    registrationId: 'r7',
    startNumber: 6,
    name: 'Gina Lux',
    ageGroupId: 'ag-w',
    ageGroup: 'W30',
    status: 'incomplete',
    certificateAvailable: false,
  },
];

function published(
  results: PublicResultLine[] = LINES,
  event: Partial<PublishedResults['event']> = {},
): PublishedResults {
  return {
    state: 'published',
    event: { ...EVENT, ...event },
    locale: 'de',
    ageGroups: AGE_GROUPS,
    results,
  };
}

/** The server's behavior for the filter: the list of one age group in order of its rank. */
function listing(
  lines: PublicResultLine[] = LINES,
  event: Partial<PublishedResults['event']> = {},
): (request: FakeRequest) => FakeResponse {
  return (request) => {
    const id = request.query.get('ageGroupId');
    if (id === null) return { body: published(lines, event) };
    if (!AGE_GROUPS.some((group) => group.id === id)) {
      return { status: 404, body: { error: 'not_found', message: 'Age group not found.' } };
    }
    const inGroup = lines
      .filter((line) => line.ageGroupId === id)
      .sort((a, b) => (a.ageGroupRank ?? 99) - (b.ageGroupRank ?? 99));
    return { body: published(inGroup, event) };
  };
}

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{`${location.pathname}${location.search}`}</p>;
}

function renderPage(
  handlers: Record<string, FakeHandler>,
  options: { route?: string; locale?: string; withLanguageSwitcher?: boolean } = {},
) {
  const { api, calls } = createFakeApi(handlers);
  const view = renderWithProviders(
    <>
      {options.withLanguageSwitcher === true ? <LanguageSwitcher /> : null}
      <main>
        <Routes>
          <Route path="/events/:eventId/results" element={<ResultsPage />} />
        </Routes>
      </main>
      <LocationProbe />
    </>,
    { api, route: options.route ?? '/events/e1/results', locale: options.locale ?? 'de' },
  );
  const resultCalls = () => calls.filter((c) => c.method === 'GET' && c.path.endsWith('/results'));
  return { ...view, calls, resultCalls };
}

const location = () => screen.getByTestId('location').textContent;

interface TableRow {
  name: string;
  cells: string[];
}

function tableRows(): TableRow[] {
  const table = screen.getByRole('table');
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) => ({
      name: within(row).getByRole('rowheader').textContent,
      cells: within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    }));
}

function headers(): string[] {
  return within(screen.getByRole('table'))
    .getAllByRole('columnheader')
    .map((cell) => cell.textContent);
}

const cell = (row: TableRow | undefined, index: number): string => {
  if (row === undefined) throw new Error('no such row');
  return row.cells[index] ?? '';
};

describe('ResultsPage: the published list (Req 7.6, 19.8)', () => {
  it('shows rank, name, start number, age group and time of every registration', async () => {
    const { resultCalls } = renderPage({ [RESULTS]: listing() });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Ergebnisse: City Time Trial' }),
    ).toBeTruthy();
    await waitFor(() => expect(document.title).toBe('Ergebnisse: City Time Trial – open-timing'));
    const table = screen.getByRole('table', { name: 'Ergebnisliste City Time Trial' });
    expect(table).toBeTruthy();
    expect(headers()).toEqual(['Platz', 'Name', 'Startnr.', 'Altersklasse', 'Zeit', 'Urkunde']);
    const [first] = tableRows();
    expect(first?.name).toBe('Anna Berg');
    // rank, start number, age group, time
    expect(first?.cells.slice(0, 4)).toEqual(['1', '12', 'W30', '12:34,56']);

    const request = resultCalls()[0];
    expect(request?.query.get('locale')).toBe('de');
    expect(request?.query.has('ageGroupId')).toBe(false);

    const formatted = createFormatters('de').isoDate('2026-06-14');
    expect(screen.getByText(formatted)).toBeTruthy();
    expect(screen.getByText(/Bielefeld/)).toBeTruthy();
  });

  it('shows the time as the server formatted it, without rounding', async () => {
    const lines = [{ ...(LINES[0] as PublicResultLine), elapsed: '1:02:03,999' }];
    renderPage({ [RESULTS]: { body: published(lines) } });
    await screen.findByRole('table');
    expect(cell(tableRows()[0], 3)).toBe('1:02:03,999');
  });

  it('numbers tied registrations as the server ranked them: 1, 1, 3 (Req 7.10)', async () => {
    renderPage({ [RESULTS]: listing() });
    await screen.findByRole('table');
    expect(
      tableRows()
        .slice(0, 3)
        .map((row) => cell(row, 0)),
    ).toEqual(['1', '1', '3']);
  });

  it('shows DNS, DNF, DSQ and incomplete with their status and without a rank (Req 7.6)', async () => {
    renderPage({ [RESULTS]: listing() });
    await screen.findByRole('table');
    const unranked = tableRows().slice(3);
    expect(unranked.map((row) => row.name)).toEqual([
      'Dirk Neu',
      'Eva Stein',
      'Finn Roth',
      'Gina Lux',
    ]);
    // The dash is for the eye; screen readers hear "kein Platz".
    expect(unranked.map((row) => cell(row, 0))).toEqual(Array(4).fill('–kein Platz'));
    expect(unranked.map((row) => cell(row, 3))).toEqual([
      'DNF (nicht im Ziel)',
      'DNS (nicht gestartet)',
      'DSQ (disqualifiziert)',
      'unvollständig',
    ]);
  });

  it('shows the names as the server sent them, abbreviated when the event does so (Req 7.9)', async () => {
    const lines = LINES.slice(0, 2).map((line, index) => ({
      ...line,
      name: index === 0 ? 'Anna B.' : 'Bernd K.',
    }));
    renderPage({ [RESULTS]: { body: published(lines, { abbreviateNames: true }) } });
    await screen.findByRole('table');
    expect(tableRows().map((row) => row.name)).toEqual(['Anna B.', 'Bernd K.']);
    expect(screen.queryByText('Anna Berg')).toBeNull();
  });

  it('says so when nobody has a result yet', async () => {
    renderPage({ [RESULTS]: { body: published([]) } });
    expect(await screen.findByText('Es liegen noch keine Ergebnisse vor.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('0 Ergebnisse')).toBeTruthy();
  });

  it('asks the server for the times in the active language and loads again after a switch', async () => {
    const handler: FakeHandler = (request) => ({
      body: published(
        LINES.slice(0, 1).map((line) => ({
          ...line,
          elapsed: request.query.get('locale') === 'en' ? '12:34.56' : '12:34,56',
        })),
      ),
    });
    const { resultCalls } = renderPage({ [RESULTS]: handler }, { withLanguageSwitcher: true });
    await screen.findByRole('table');
    expect(cell(tableRows()[0], 3)).toBe('12:34,56');

    await userEvent.setup().selectOptions(screen.getByLabelText('Sprache'), 'en');
    await waitFor(() => {
      expect(cell(tableRows()[0], 3)).toBe('12:34.56');
    });
    expect(resultCalls().map((call) => call.query.get('locale'))).toEqual(['de', 'en']);
    expect(headers()[0]).toBe('Rank');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Results: City Time Trial' }),
    ).toBeTruthy();
  });

  it('is in English for English visitors', async () => {
    renderPage({ [RESULTS]: listing() }, { locale: 'en' });
    await screen.findByRole('table', { name: 'Results of City Time Trial' });
    expect(headers()).toEqual(['Rank', 'Name', 'Start no.', 'Age group', 'Time', 'Certificate']);
    expect(screen.getByText('7 results')).toBeTruthy();
    expect(cell(tableRows()[3], 3)).toBe('DNF (did not finish)');
    expect(screen.getByLabelText('Age group')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Generate certificate for / })).toHaveLength(3);
  });
});

describe('ResultsPage: the age group filter (Req 7.6)', () => {
  it('is a labelled select with all age groups', async () => {
    renderPage({ [RESULTS]: listing() });
    const select = await screen.findByLabelText('Altersklasse');
    expect(select.tagName).toBe('SELECT');
    expect(
      within(select as HTMLSelectElement)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Alle Altersklassen', 'M40', 'W30']);
    expect((select as HTMLSelectElement).value).toBe('');
  });

  it('filters, writes ?ageGroup= to the address and announces the count', async () => {
    const user = userEvent.setup();
    const { resultCalls } = renderPage({ [RESULTS]: listing() });
    const select = await screen.findByLabelText('Altersklasse');
    const count = screen.getByText('7 Ergebnisse');
    expect(count.getAttribute('role')).toBe('status');

    await user.selectOptions(select, 'W30');

    await waitFor(() => {
      expect(tableRows()).toHaveLength(4);
    });
    expect(location()).toBe('/events/e1/results?ageGroup=ag-w');
    expect(resultCalls().at(-1)?.query.get('ageGroupId')).toBe('ag-w');
    // The same live region now says how many results the filter left.
    expect(count.textContent).toBe('4 Ergebnisse in der Altersklasse W30');
    expect(count.isConnected).toBe(true);
    // The select keeps the focus while the list changes.
    expect(document.activeElement).toBe(select);

    // The list is ordered by the rank in the group, which comes first; the overall rank follows.
    expect(headers()).toEqual([
      'Platz in Altersklasse',
      'Name',
      'Startnr.',
      'Altersklasse',
      'Gesamtplatz',
      'Zeit',
      'Urkunde',
    ]);
    const rows = tableRows();
    expect(rows.slice(0, 2).map((row) => [row.name, cell(row, 0), cell(row, 3)])).toEqual([
      ['Anna Berg', '1', '1'],
      ['Carla Voss', '2', '3'],
    ]);
    expect(rows.every((row) => cell(row, 2) === 'W30')).toBe(true);
    expect(
      screen.getByRole('table', { name: 'Ergebnisliste City Time Trial, Altersklasse W30' }),
    ).toBeTruthy();
  });

  it('shows everybody again with "Alle Altersklassen" and removes the parameter', async () => {
    const user = userEvent.setup();
    renderPage({ [RESULTS]: listing() }, { route: '/events/e1/results?ageGroup=ag-m' });
    const select = (await screen.findByLabelText('Altersklasse')) as HTMLSelectElement;
    await waitFor(() => {
      expect(tableRows()).toHaveLength(3);
    });
    expect(select.value).toBe('ag-m');
    expect(screen.getByText('3 Ergebnisse in der Altersklasse M40')).toBeTruthy();

    await user.selectOptions(select, 'Alle Altersklassen');
    await waitFor(() => {
      expect(tableRows()).toHaveLength(7);
    });
    expect(location()).toBe('/events/e1/results');
    expect(headers()[0]).toBe('Platz');
  });

  it('opens a link with ?ageGroup= with the group already chosen', async () => {
    const { resultCalls } = renderPage(
      { [RESULTS]: listing() },
      { route: '/events/e1/results?ageGroup=ag-w' },
    );
    await screen.findByRole('table');
    expect(resultCalls()).toHaveLength(1);
    expect(resultCalls()[0]?.query.get('ageGroupId')).toBe('ag-w');
    expect((screen.getByLabelText('Altersklasse') as HTMLSelectElement).value).toBe('ag-w');
  });

  it('shows the whole list for an age group that does not exist (an old link)', async () => {
    const { resultCalls } = renderPage(
      { [RESULTS]: listing() },
      { route: '/events/e1/results?ageGroup=deleted' },
    );
    await screen.findByRole('table');
    expect(tableRows()).toHaveLength(7);
    expect(resultCalls().map((call) => call.query.get('ageGroupId'))).toEqual(['deleted', null]);
    expect((screen.getByLabelText('Altersklasse') as HTMLSelectElement).value).toBe('');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('has no filter for an event without age groups', async () => {
    const body = { ...published(), ageGroups: [] };
    renderPage({ [RESULTS]: { body } });
    await screen.findByRole('table');
    expect(screen.queryByLabelText('Altersklasse')).toBeNull();
  });
});

describe('ResultsPage: results that are not yet published (Req 8.7)', () => {
  it('shows the "not yet published" notice instead of a list', async () => {
    renderPage({ [RESULTS]: { body: { state: 'not_published' } } });
    expect(await screen.findByText('Noch nicht veröffentlicht')).toBeTruthy();
    expect(screen.getByText(/noch nicht veröffentlicht\. Bitte schauen Sie später/)).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Ergebnisse' })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByLabelText('Altersklasse')).toBeNull();
    expect(screen.queryByLabelText('Passwort')).toBeNull();
  });

  it('checks again on request and moves the focus to the heading when the list is there', async () => {
    let open = false;
    const { resultCalls } = renderPage({
      [RESULTS]: () => ({ body: open ? published() : { state: 'not_published' } }),
    });
    const button = await screen.findByRole('button', { name: 'Erneut prüfen' });
    button.focus();

    await userEvent.setup().click(button);
    // Still closed: the notice stays and the button is where it was.
    await waitFor(() => {
      expect(resultCalls()).toHaveLength(2);
    });
    expect(screen.getByRole('button', { name: 'Erneut prüfen' })).toBeTruthy();

    open = true;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Erneut prüfen' }));
    await screen.findByRole('table');
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });
});

describe('ResultsPage: errors', () => {
  it('says that the event does not exist', async () => {
    renderPage({});
    expect(await screen.findByText('Die Ergebnisse konnten nicht geladen werden.')).toBeTruthy();
    expect(screen.getByText(/Veranstaltung wurde nicht gefunden/)).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('offers a new try after a server error', async () => {
    let failing = true;
    renderPage({
      [RESULTS]: () =>
        failing
          ? { status: 500, body: { error: 'internal_error', message: 'An error occurred.' } }
          : { body: published() },
    });
    expect(await screen.findByText(/Es ist ein Fehler aufgetreten/)).toBeTruthy();
    failing = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    await screen.findByRole('table');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('ResultsPage: the password prompt (Req 8.1-8.4)', () => {
  const needsPassword: FakeResponse = {
    status: 401,
    body: { error: 'access_password_required', message: 'The access password is required.' },
  };

  /** A server that accepts the password "secret" and then lets the visitor in. */
  function protectedEvent() {
    let granted = false;
    const handlers: Record<string, FakeHandler> = {
      [RESULTS]: (): FakeResponse =>
        granted ? { body: published(LINES, { hasAccessPassword: true }) } : needsPassword,
      [ACCESS]: (request) => {
        const password = (request.body as { password: string }).password;
        if (password === 'secret') {
          granted = true;
          return {};
        }
        return {
          status: 401,
          body: { error: 'invalid_access_password', message: 'The access password is incorrect.' },
        };
      },
    };
    return handlers;
  }

  it('asks for the password and puts the focus into the field', async () => {
    renderPage(protectedEvent());
    const input = await screen.findByLabelText('Passwort');
    expect(screen.getByRole('heading', { level: 2, name: 'Passwort erforderlich' })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('type')).toBe('password');
    // The introduction is read with the field.
    expect(input.getAttribute('aria-describedby')).toBeTruthy();
    const form = input.closest('form');
    // Never a GET: the password must not end up in the address, even without the script.
    expect(form?.getAttribute('method')).toBe('post');
  });

  it('sends the password in the body, not in the address, and then shows the list', async () => {
    const user = userEvent.setup();
    const { calls } = renderPage(protectedEvent());
    await user.type(await screen.findByLabelText('Passwort'), 'secret{Enter}');

    await screen.findByRole('table');
    const post = calls.find((call) => call.method === 'POST');
    expect(post?.path).toBe('/api/public/events/e1/access');
    expect(post?.body).toEqual({ password: 'secret' });
    expect([...(post?.query.keys() ?? [])]).toEqual([]);
    expect(location()).toBe('/events/e1/results');
    expect(screen.queryByLabelText('Passwort')).toBeNull();
    // The prompt is gone, so the heading takes the focus.
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });

  it('answers a wrong password with one generic message and keeps the prompt', async () => {
    const user = userEvent.setup();
    renderPage(protectedEvent());
    const input = await screen.findByLabelText('Passwort');
    await user.type(input, 'guess{Enter}');

    const summary = await screen.findByRole('alert');
    expect(within(summary).getByText('Das Passwort ist falsch.')).toBeTruthy();
    expect(document.activeElement).toBe(summary);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getAllByText('Das Passwort ist falsch.')).toHaveLength(2);
    expect(screen.queryByRole('table')).toBeNull();
    // The message does not contain what was typed.
    expect(document.body.textContent).not.toContain('guess');

    // A second try with the right password works.
    await user.clear(input);
    await user.type(input, 'secret{Enter}');
    await screen.findByRole('table');
  });

  it('does not send an empty password', async () => {
    const user = userEvent.setup();
    const { calls } = renderPage(protectedEvent());
    await screen.findByLabelText('Passwort');
    await user.click(screen.getByRole('button', { name: 'Ergebnisse anzeigen' }));
    expect((await screen.findAllByText('Bitte geben Sie das Passwort ein.')).length).toBe(2);
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it.each([
    ['600', 'Bitte warten Sie 10 Minuten'],
    ['61', 'Bitte warten Sie 2 Minuten'],
    ['45', 'Bitte warten Sie 45 Sekunden'],
    ['1', 'Bitte warten Sie 1 Sekunde '],
  ])('tells a blocked visitor to wait when Retry-After is %s s (Req 8.4)', async (after, text) => {
    const handlers = protectedEvent();
    handlers[ACCESS] = {
      status: 429,
      headers: { 'Retry-After': after },
      body: { error: 'too_many_attempts', message: 'Too many incorrect attempts.' },
    };
    renderPage(handlers);
    await userEvent.setup().type(await screen.findByLabelText('Passwort'), 'x{Enter}');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(`Zu viele falsche Eingaben. ${text}`);
    // The prompt stays so that the visitor can try again later.
    expect(screen.getByLabelText('Passwort')).toBeTruthy();
  });

  it('falls back to a general text when a block comes without Retry-After', async () => {
    const handlers = protectedEvent();
    handlers[ACCESS] = {
      status: 429,
      body: { error: 'too_many_attempts', message: 'Too many incorrect attempts.' },
    };
    renderPage(handlers);
    await userEvent.setup().type(await screen.findByLabelText('Passwort'), 'x{Enter}');
    expect((await screen.findByRole('alert')).textContent).toContain('Zu viele Versuche.');
  });

  it('shows a network failure as such, not as a wrong password', async () => {
    const handlers = protectedEvent();
    handlers[ACCESS] = {
      status: 502,
      body: { error: 'bad_gateway', message: 'Bad gateway' },
    };
    renderPage(handlers);
    await userEvent.setup().type(await screen.findByLabelText('Passwort'), 'x{Enter}');
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Es ist ein Fehler aufgetreten',
    );
    expect(screen.queryByText('Das Passwort ist falsch.')).toBeNull();
  });

  it('is in English for English visitors', async () => {
    renderPage(protectedEvent(), { locale: 'en' });
    expect(await screen.findByLabelText('Password')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Password required' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show results' })).toBeTruthy();
  });
});

describe('ResultsPage: the certificate action (Req 9.1, 9.6, 9.7)', () => {
  const clicked: { download: string; href: string }[] = [];
  const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };

  beforeEach(() => {
    clicked.length = 0;
    URL.createObjectURL = vi.fn(() => 'blob:certificate');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push({ download: this.download, href: this.href });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    URL.createObjectURL = original.create;
    URL.revokeObjectURL = original.revoke;
  });

  const pdf = (filename?: string): FakeHandler => ({
    body: '%PDF-1.4',
    headers: {
      'Content-Type': 'application/pdf',
      ...(filename === undefined
        ? {}
        : { 'Content-Disposition': `attachment; filename="${filename}"` }),
    },
  });

  it('offers it for each valid result and not for DNS, DNF, DSQ or incomplete', async () => {
    renderPage({ [RESULTS]: listing() });
    await screen.findByRole('table');
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    const withButton = rows.filter((row) => within(row).queryByRole('button') !== null);
    expect(withButton.map((row) => within(row).getByRole('rowheader').textContent)).toEqual([
      'Anna Berg',
      'Bernd Koch',
      'Carla Voss',
    ]);
    // The name says whose certificate it is; the visible text is the start of it (WCAG 2.5.3).
    expect(screen.getByRole('button', { name: 'Urkunde erstellen für Anna Berg' })).toBeTruthy();
  });

  it('hides the action and its column when the organizer disabled certificates (Req 9.7)', async () => {
    // Even if the lines still said "available", the setting of the event wins.
    renderPage({ [RESULTS]: listing(LINES, { certificatesEnabled: false }) });
    await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: /Urkunde/ })).toBeNull();
    expect(headers()).not.toContain('Urkunde');
  });

  it('shows no certificate column when no listed result is eligible', async () => {
    renderPage({ [RESULTS]: { body: published(LINES.slice(3)) } });
    await screen.findByRole('table');
    expect(headers()).not.toContain('Urkunde');
  });

  it('never offers it for a row with a status, whatever the server says', async () => {
    const lines = LINES.map((line) => ({ ...line, certificateAvailable: true }));
    renderPage({ [RESULTS]: { body: published(lines) } });
    await screen.findByRole('table');
    expect(screen.getAllByRole('button', { name: /^Urkunde erstellen/ })).toHaveLength(3);
  });

  it('downloads the PDF under the name of the server and says so', async () => {
    const user = userEvent.setup();
    const { calls } = renderPage({
      [RESULTS]: listing(),
      [CERTIFICATE('r1')]: pdf('urkunde-anna.pdf'),
    });
    await user.click(
      await screen.findByRole('button', { name: 'Urkunde erstellen für Anna Berg' }),
    );

    expect(
      await screen.findByText('Die Urkunde für Anna Berg wurde heruntergeladen.'),
    ).toBeTruthy();
    const request = calls.find((call) => call.path.endsWith('/certificates/r1'));
    expect(request?.method).toBe('POST');
    expect(request?.query.get('locale')).toBe('de');
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(clicked).toEqual([{ download: 'urkunde-anna.pdf', href: 'blob:certificate' }]);
    // The visitor stays on the list; the button works again.
    expect(
      screen
        .getByRole('button', { name: 'Urkunde erstellen für Anna Berg' })
        .getAttribute('aria-disabled'),
    ).toBeNull();
  });

  it('names the file itself when the server sends no name', async () => {
    renderPage({ [RESULTS]: listing(), [CERTIFICATE('r2')]: pdf() });
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Urkunde erstellen für Bernd Koch' }));
    await screen.findByText('Die Urkunde für Bernd Koch wurde heruntergeladen.');
    expect(clicked[0]?.download).toBe('certificate-r2.pdf');
  });

  it('shows the busy state and ignores a second click while the PDF is made', async () => {
    const { calls } = renderPage({ [RESULTS]: listing(), [CERTIFICATE('r1')]: pdf('a.pdf') });
    const button = await screen.findByRole('button', { name: 'Urkunde erstellen für Anna Berg' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.textContent).toContain('Wird erstellt …');
    // Still focusable: a disabled button would lose the keyboard focus.
    expect((button as HTMLButtonElement).disabled).toBe(false);
    await screen.findByText('Die Urkunde für Anna Berg wurde heruntergeladen.');
    expect(calls.filter((call) => call.path.endsWith('/certificates/r1'))).toHaveLength(1);
  });

  it.each([
    ['certificate_not_available', 'Für diesen Eintrag ist keine Urkunde verfügbar.'],
    ['certificates_disabled', 'Urkunden sind für diese Veranstaltung nicht verfügbar.'],
  ])('shows why a certificate could not be made (%s)', async (code, reason) => {
    renderPage({
      [RESULTS]: listing(),
      [CERTIFICATE('r1')]: { status: 404, body: { error: code, message: 'No.' } },
    });
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Urkunde erstellen für Anna Berg' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(
      `Die Urkunde für Anna Berg konnte nicht erstellt werden. ${reason}`,
    );
    expect(clicked).toEqual([]);
    expect(
      screen
        .getByRole('button', { name: 'Urkunde erstellen für Anna Berg' })
        .getAttribute('aria-disabled'),
    ).toBeNull();
  });

  it('shows a network failure and clears the message on the next try', async () => {
    let failing = true;
    renderPage({
      [RESULTS]: listing(),
      [CERTIFICATE('r1')]: () =>
        failing
          ? { status: 500, body: { error: 'internal_error', message: 'An error occurred.' } }
          : { body: '%PDF', headers: { 'Content-Type': 'application/pdf' } },
    });
    const user = userEvent.setup();
    const button = await screen.findByRole('button', { name: 'Urkunde erstellen für Anna Berg' });
    await user.click(button);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'konnte nicht erstellt werden',
    );

    failing = false;
    await user.click(button);
    await screen.findByText('Die Urkunde für Anna Berg wurde heruntergeladen.');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('asks for the password again when the access has ended', async () => {
    renderPage({
      [RESULTS]: listing(),
      [CERTIFICATE('r1')]: {
        status: 401,
        body: { error: 'access_password_required', message: 'The access password is required.' },
      },
    });
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Urkunde erstellen für Anna Berg' }));
    const input = await screen.findByLabelText('Passwort');
    expect(document.activeElement).toBe(input);
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('generates the certificate in the language of the page', async () => {
    const { calls } = renderPage(
      { [RESULTS]: listing(), [CERTIFICATE('r1')]: pdf('c.pdf') },
      { locale: 'en' },
    );
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Generate certificate for Anna Berg' }));
    await screen.findByText('The certificate for Anna Berg has been downloaded.');
    expect(calls.find((call) => call.path.endsWith('/certificates/r1'))?.query.get('locale')).toBe(
      'en',
    );
  });
});

describe('ResultsPage: accessibility (Req 13.4)', () => {
  const needsPassword: FakeHandler = {
    status: 401,
    body: { error: 'access_password_required', message: 'The access password is required.' },
  };

  it('has no violations: the list', async () => {
    const { container } = renderPage({ [RESULTS]: listing() });
    await screen.findByRole('table');
    await expectNoA11yViolations(container);
  });

  it('has no violations: the list of one age group', async () => {
    const { container } = renderPage(
      { [RESULTS]: listing() },
      { route: '/events/e1/results?ageGroup=ag-w' },
    );
    await screen.findByRole('table');
    await expectNoA11yViolations(container);
  });

  it('has no violations: the list in English, after a certificate failed', async () => {
    const { container } = renderPage(
      {
        [RESULTS]: listing(),
        [CERTIFICATE('r1')]: {
          status: 404,
          body: { error: 'certificate_not_available', message: '' },
        },
      },
      { locale: 'en' },
    );
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Generate certificate for Anna Berg' }));
    await screen.findByRole('alert');
    await expectNoA11yViolations(container);
  });

  it('has no violations: no results yet', async () => {
    const { container } = renderPage({ [RESULTS]: { body: published([]) } });
    await screen.findByText('Es liegen noch keine Ergebnisse vor.');
    await expectNoA11yViolations(container);
  });

  it('has no violations: not yet published', async () => {
    const { container } = renderPage({ [RESULTS]: { body: { state: 'not_published' } } });
    await screen.findByText('Noch nicht veröffentlicht');
    await expectNoA11yViolations(container);
  });

  it('has no violations: the password prompt, also with its error', async () => {
    const { container } = renderPage({
      [RESULTS]: needsPassword,
      [ACCESS]: {
        status: 401,
        body: { error: 'invalid_access_password', message: 'The access password is incorrect.' },
      },
    });
    const input = await screen.findByLabelText('Passwort');
    await expectNoA11yViolations(container);
    await userEvent.setup().type(input, 'nope{Enter}');
    await screen.findByRole('alert');
    await expectNoA11yViolations(container);
  });

  it('has no violations: the error state', async () => {
    const { container } = renderPage({});
    await screen.findByRole('alert');
    await expectNoA11yViolations(container);
  });

  it('has exactly one h1 and a labelled table with column and row headers', async () => {
    renderPage({ [RESULTS]: listing() });
    await screen.findByRole('table');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const table = screen.getByRole('table');
    expect(table.querySelector('caption')?.textContent).toBe('Ergebnisliste City Time Trial');
    for (const th of table.querySelectorAll('thead th'))
      expect(th.getAttribute('scope')).toBe('col');
    for (const th of table.querySelectorAll('tbody th'))
      expect(th.getAttribute('scope')).toBe('row');
  });
});
