import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { GenerateStartListInput, RegistrationView } from '../../../api';
import { expectNoA11yViolations } from '../../../test/axe';
import type { FakeHandler, FakeRequest } from '../../../test/fake-api';
import {
  AGE_GROUPS,
  failure,
  makeEvent,
  makeRegistration,
  renderAdmin,
} from '../lib/test-fixtures';

const ROUTE = '/admin/events/e1/start-list';
const PRINT_ROUTE = `${ROUTE}/print`;
const at = (hour: number, minute: number, second = 0, ms = 0): number =>
  new Date(2027, 4, 15, hour, minute, second, ms).getTime();

const anna = makeRegistration('r1', { firstName: 'Anna', lastName: 'Müller', createdAt: 1 });
const bernd = makeRegistration('r2', {
  firstName: 'Bernd',
  lastName: 'Ärmel',
  gender: 'male',
  ageGroupId: 'g2',
  createdAt: 2,
});
const carla = makeRegistration('r3', { firstName: 'Carla', lastName: 'Zander', createdAt: 3 });

/**
 * A fake server that behaves like the real one: the POST gives start numbers and times to the
 * registrations that have none, in the order the request asks for, and the next GETs show them.
 */
function setup(
  initial: RegistrationView[] = [anna, bernd, carla],
  eventOverrides: Parameters<typeof makeEvent>[0] = {},
) {
  const state = { rows: [...initial] };
  const posts: GenerateStartListInput[] = [];
  const handlers: Record<string, FakeHandler> = {
    'GET /api/events/e1': () => ({
      body: { event: makeEvent({ registrationCount: state.rows.length, ...eventOverrides }) },
    }),
    'GET /api/events/e1/registrations': () => ({
      body: { registrations: state.rows, total: state.rows.length },
    }),
    'GET /api/events/e1/age-groups': { body: { ageGroups: AGE_GROUPS } },
    'POST /api/events/e1/start-list': (request: FakeRequest) => {
      const input = request.body as GenerateStartListInput;
      posts.push(input);
      const pending = state.rows.filter((r) => r.startNumber === undefined);
      const ordered =
        input.order === 'manual'
          ? (input.manualOrder ?? []).map(
              (id) => pending.find((r) => r.id === id) as RegistrationView,
            )
          : pending;
      const interval = input.startInterval ?? eventOverrides.startInterval ?? 0;
      const taken = state.rows.map((r) => r.startNumber ?? 0);
      const times = state.rows.map((r) => r.startTime ?? -Infinity);
      const first = Math.max(
        input.firstStartNumber === undefined ? 0 : input.firstStartNumber - 1,
        ...taken,
      );
      const nextTime =
        Math.max(...times) === -Infinity
          ? (input.firstStartTime ?? 0)
          : Math.max(...times) + interval;
      ordered.forEach((row, index) => {
        state.rows = state.rows.map((r) =>
          r.id === row.id
            ? { ...r, startNumber: first + 1 + index, startTime: nextTime + index * interval }
            : r,
        );
      });
      return { body: { assigned: ordered.length, startList: [] } };
    },
  };
  return { state, handlers, posts };
}

const form = () =>
  screen.findByRole('button', { name: /Startliste erzeugen|Fehlende Startnummern/ });
const listTable = () => screen.findByRole('table', { name: 'Startliste' });
const tableRows = async () =>
  within(await listTable())
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole('cell')
        .concat(within(row).queryAllByRole('rowheader'))
        .map((cell) => cell.textContent),
    );
const firstStartTime = () => screen.getByLabelText(/Erste Startzeit/);
const interval = () => screen.getByLabelText(/Startintervall/);
const firstStartNumber = () => screen.getByLabelText(/Erste Startnummer/);
const setStart = (value: string) => {
  fireEvent.change(firstStartTime(), { target: { value } });
};

describe('start list page (Req 4.4, 2.6)', () => {
  it('shows the summary, the generate form and an empty start list', async () => {
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers);
    expect(await screen.findByRole('heading', { level: 1, name: 'Startliste' })).toBeTruthy();
    await form();
    expect(screen.getByText('0 von 3 Anmeldungen haben Startnummer und Startzeit.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Startliste erzeugen' })).toBeTruthy();
    expect(screen.getByLabelText('Reihenfolge')).toBeTruthy();
    expect((screen.getByLabelText('Reihenfolge') as HTMLSelectElement).value).toBe('random');
    expect(screen.getByText('Noch keine Startnummern vergeben.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Druckansicht öffnen' }).getAttribute('href')).toBe(
      '/admin/events/e1/start-list/print',
    );
    await waitFor(() => expect(document.title).toContain('Startliste – Zeitfahren Testhausen'));
  });

  it('offers the three orders of Req 4.4', async () => {
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers);
    await form();
    const options = within(screen.getByLabelText('Reihenfolge')).getAllByRole('option');
    expect(options.map((o) => [(o as HTMLOptionElement).value, o.textContent])).toEqual([
      ['random', 'Zufällig'],
      ['registration_time', 'Nach Anmeldezeitpunkt'],
      ['manual', 'Von Hand'],
    ]);
  });

  it('uses the start interval of the event as default, in seconds', async () => {
    const { handlers } = setup([anna], { startInterval: 30500 });
    renderAdmin(ROUTE, handlers);
    await form();
    expect((interval() as HTMLInputElement).value).toBe('30.5');
  });

  it('checks the entries and lists every problem before it calls the server', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.click(await form());
    const summary = screen.getByRole('alert');
    expect(
      within(summary)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([
      'Erste Startzeit: Bitte geben Sie die erste Startzeit an.',
      'Startintervall (Sekunden): Bitte geben Sie ein Startintervall an. Die Veranstaltung hat keines.',
    ]);
    expect(document.activeElement).toBe(summary);
    expect(firstStartTime().getAttribute('aria-invalid')).toBe('true');
    expect(interval().getAttribute('aria-invalid')).toBe('true');
    expect(calls.some((call) => call.method === 'POST')).toBe(false);

    setStart('2027-05-15T10:00');
    await user.type(interval(), '0');
    await user.type(firstStartNumber(), '0');
    await user.click(screen.getByRole('button', { name: 'Startliste erzeugen' }));
    expect(
      within(screen.getByRole('alert'))
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([
      'Erste Startnummer: Der Wert muss mindestens 1 sein.',
      'Startintervall (Sekunden): Bitte geben Sie eine Zahl größer als 0 an.',
    ]);
    // The link of the summary moves focus to the field.
    await user.click(within(screen.getByRole('alert')).getAllByRole('link')[1] as HTMLElement);
    expect(document.activeElement).toBe(interval());
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('generates a random start list from the first start time and interval', async () => {
    const user = userEvent.setup();
    const { handlers, posts } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    await form();
    setStart('2027-05-15T10:00:00');
    await user.type(interval(), '0,5');
    await user.type(firstStartNumber(), '100');
    await user.click(screen.getByRole('button', { name: 'Startliste erzeugen' }));

    expect(
      await screen.findByText(
        'Die Startliste wurde ergänzt: 3 Anmeldungen haben Startnummer und Startzeit erhalten.',
      ),
    ).toBeTruthy();
    expect(posts).toEqual([
      { order: 'random', firstStartTime: at(10, 0), firstStartNumber: 100, startInterval: 500 },
    ]);
    // The list and the event (its counters) are loaded again.
    const gets = (path: string) =>
      calls.filter((call) => call.method === 'GET' && call.path === path).length;
    expect(gets('/api/events/e1/registrations')).toBe(2);
    expect(gets('/api/events/e1')).toBe(2);
    expect(await tableRows()).toEqual([
      ['100', '10:00:00,000', 'W 30-39', '', 'Müller, Anna'],
      ['101', '10:00:00,500', 'M 30-39', '', 'Ärmel, Bernd'],
      ['102', '10:00:01,000', 'W 30-39', '', 'Zander, Carla'],
    ]);
    expect(screen.getByText('3 von 3 Anmeldungen haben Startnummer und Startzeit.')).toBeTruthy();
    // Nothing is left to assign: the form gives way to a note.
    expect(screen.getByText(/Es gibt nichts zu ergänzen/)).toBeTruthy();
    expect(screen.queryByLabelText('Reihenfolge')).toBeNull();
  });

  it('sends the interval of the event when the field is left as it is', async () => {
    const user = userEvent.setup();
    const { handlers, posts } = setup([anna, bernd], { startInterval: 30000 });
    renderAdmin(ROUTE, handlers);
    await form();
    setStart('2027-05-15T09:30');
    await user.click(screen.getByRole('button', { name: 'Startliste erzeugen' }));
    await screen.findByText(/Die Startliste wurde ergänzt: 2 Anmeldungen/);
    expect(posts).toEqual([{ order: 'random', firstStartTime: at(9, 30), startInterval: 30000 }]);
    expect(await tableRows()).toEqual([
      ['1', '09:30:00', 'W 30-39', '', 'Müller, Anna'],
      ['2', '09:30:30', 'M 30-39', '', 'Ärmel, Bernd'],
    ]);
  });

  it('generates in the order of the registration time', async () => {
    const user = userEvent.setup();
    const { handlers, posts } = setup();
    renderAdmin(ROUTE, handlers);
    await form();
    await user.selectOptions(screen.getByLabelText('Reihenfolge'), 'registration_time');
    setStart('2027-05-15T10:00');
    await user.type(interval(), '60');
    await user.click(screen.getByRole('button', { name: 'Startliste erzeugen' }));
    await screen.findByText(/Die Startliste wurde ergänzt/);
    expect(posts).toEqual([
      { order: 'registration_time', firstStartTime: at(10, 0), startInterval: 60000 },
    ]);
    expect((await tableRows()).map((row) => row[4])).toEqual([
      'Müller, Anna',
      'Ärmel, Bernd',
      'Zander, Carla',
    ]);
  });

  it('puts the order by hand with buttons and sends the ids in that order', async () => {
    const user = userEvent.setup();
    const { handlers, posts } = setup();
    renderAdmin(ROUTE, handlers);
    await form();
    expect(screen.queryByRole('list', { name: /Startreihenfolge/ })).toBeNull();
    await user.selectOptions(screen.getByLabelText('Reihenfolge'), 'manual');
    const list = screen.getByRole('list', {
      name: 'Startreihenfolge der Anmeldungen ohne Startnummer',
    });
    const names = () =>
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.querySelector('.admin-manual-order__name')?.textContent);
    expect(names()).toEqual(['Müller, Anna', 'Ärmel, Bernd', 'Zander, Carla']);
    // The ends cannot move further.
    expect(
      screen
        .getByRole('button', { name: 'Müller, Anna nach oben verschieben' })
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(
      screen
        .getByRole('button', { name: 'Zander, Carla nach unten verschieben' })
        .hasAttribute('disabled'),
    ).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Zander, Carla nach oben verschieben' }));
    expect(names()).toEqual(['Müller, Anna', 'Zander, Carla', 'Ärmel, Bernd']);
    expect(screen.getByText('Zander, Carla steht jetzt an Position 2 von 3.')).toBeTruthy();
    // Focus follows the moved entry.
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Zander, Carla nach oben verschieben' }),
    );
    await user.click(screen.getByRole('button', { name: 'Zander, Carla nach oben verschieben' }));
    expect(names()).toEqual(['Zander, Carla', 'Müller, Anna', 'Ärmel, Bernd']);
    // At the top the pressed button is disabled: focus goes to the other one.
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Zander, Carla nach unten verschieben' }),
    );

    setStart('2027-05-15T10:00');
    await user.type(interval(), '30');
    await user.click(screen.getByRole('button', { name: 'Startliste erzeugen' }));
    await screen.findByText(/Die Startliste wurde ergänzt/);
    expect(posts).toEqual([
      {
        order: 'manual',
        firstStartTime: at(10, 0),
        startInterval: 30000,
        manualOrder: ['r3', 'r1', 'r2'],
      },
    ]);
    expect((await tableRows()).map((row) => [row[0], row[4]])).toEqual([
      ['1', 'Zander, Carla'],
      ['2', 'Müller, Anna'],
      ['3', 'Ärmel, Bernd'],
    ]);
  });

  it('does not send the manual order for another order', async () => {
    const user = userEvent.setup();
    const { handlers, posts } = setup();
    renderAdmin(ROUTE, handlers);
    await form();
    await user.selectOptions(screen.getByLabelText('Reihenfolge'), 'manual');
    await user.selectOptions(screen.getByLabelText('Reihenfolge'), 'random');
    setStart('2027-05-15T10:00');
    await user.type(interval(), '30');
    await user.click(screen.getByRole('button', { name: 'Startliste erzeugen' }));
    await screen.findByText(/Die Startliste wurde ergänzt/);
    expect(posts[0]).not.toHaveProperty('manualOrder');
  });
});

describe('regenerating the start list (Req 4.8, 4.9)', () => {
  const assigned = [
    makeRegistration('r1', {
      firstName: 'Anna',
      lastName: 'Müller',
      startNumber: 7,
      startTime: at(10, 0),
      createdAt: 1,
    }),
    makeRegistration('r2', {
      firstName: 'Bernd',
      lastName: 'Ärmel',
      startNumber: 8,
      startTime: at(10, 1),
      createdAt: 2,
    }),
  ];
  const late = makeRegistration('r3', { firstName: 'Carla', lastName: 'Zander', createdAt: 3 });
  const later = makeRegistration('r4', { firstName: 'Dora', lastName: 'Neumann', createdAt: 4 });

  it('shows what is assigned and offers to complete the list', async () => {
    const { handlers } = setup([...assigned, late]);
    renderAdmin(ROUTE, handlers, { locale: 'de' });
    await form();
    expect(screen.getByText('2 von 3 Anmeldungen haben Startnummer und Startzeit.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Startliste ergänzen' })).toBeTruthy();
    expect(
      screen.getByText(/Bereits vergebene Startnummern und Startzeiten bleiben unverändert/),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fehlende Startnummern ergänzen' })).toBeTruthy();
    // The first start time is only needed while nothing is assigned.
    expect(firstStartTime().hasAttribute('required')).toBe(false);
    expect(await tableRows()).toEqual([
      ['7', '10:00:00', 'W 30-39', '', 'Müller, Anna'],
      ['8', '10:01:00', 'W 30-39', '', 'Ärmel, Bernd'],
    ]);
  });

  it('sends no first start time and assigns only the registrations without a number', async () => {
    const user = userEvent.setup();
    const { handlers, posts } = setup([...assigned, late, later], { startInterval: 60000 });
    renderAdmin(ROUTE, handlers);
    await form();
    await user.click(screen.getByRole('button', { name: 'Fehlende Startnummern ergänzen' }));
    expect(
      await screen.findByText(
        'Die Startliste wurde ergänzt: 2 Anmeldungen haben Startnummer und Startzeit erhalten.',
      ),
    ).toBeTruthy();
    expect(posts).toEqual([{ order: 'random', startInterval: 60000 }]);
    // Assigned entries stay as they were, new ones follow the highest number and last time.
    expect(await tableRows()).toEqual([
      ['7', '10:00:00', 'W 30-39', '', 'Müller, Anna'],
      ['8', '10:01:00', 'W 30-39', '', 'Ärmel, Bernd'],
      ['9', '10:02:00', 'W 30-39', '', 'Zander, Carla'],
      ['10', '10:03:00', 'W 30-39', '', 'Neumann, Dora'],
    ]);
  });

  it('lists only the registrations without a number in the manual order', async () => {
    const user = userEvent.setup();
    const { handlers, posts } = setup([...assigned, late, later], { startInterval: 60000 });
    renderAdmin(ROUTE, handlers);
    await form();
    await user.selectOptions(screen.getByLabelText('Reihenfolge'), 'manual');
    const list = screen.getByRole('list', {
      name: 'Startreihenfolge der Anmeldungen ohne Startnummer',
    });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Neumann, Dora nach oben verschieben' }));
    await user.click(screen.getByRole('button', { name: 'Fehlende Startnummern ergänzen' }));
    await screen.findByText(/Die Startliste wurde ergänzt/);
    expect(posts).toEqual([{ order: 'manual', startInterval: 60000, manualOrder: ['r4', 'r3'] }]);
  });

  it('treats a registration with a number but no start time as waiting', async () => {
    const half = makeRegistration('r5', { firstName: 'Eva', lastName: 'Halb', startNumber: 9 });
    const { handlers } = setup([...assigned, half]);
    renderAdmin(ROUTE, handlers);
    await form();
    expect(screen.getByText('2 von 3 Anmeldungen haben Startnummer und Startzeit.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fehlende Startnummern ergänzen' })).toBeTruthy();
    // The row is listed, its missing start time is shown as a dash.
    expect((await tableRows()).at(-1)).toEqual(['9', '–', 'W 30-39', '', 'Halb, Eva']);
  });

  it('says there is nothing to add when every registration has a start', async () => {
    const { handlers } = setup(assigned);
    renderAdmin(ROUTE, handlers);
    expect(await screen.findByText(/Es gibt nichts zu ergänzen/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /ergänzen|erzeugen/ })).toBeNull();
  });

  it('says so when there are no registrations at all', async () => {
    const { handlers } = setup([]);
    renderAdmin(ROUTE, handlers);
    expect(await screen.findByText(/Es gibt noch keine Anmeldungen/)).toBeTruthy();
    expect(screen.queryByText(/Es gibt nichts zu ergänzen/)).toBeNull();
    expect(screen.getByText('Noch keine Startnummern vergeben.')).toBeTruthy();
  });

  it('shows a half-second start time with milliseconds only when one has them', async () => {
    const fractional = [
      makeRegistration('r1', { startNumber: 1, startTime: at(10, 0, 0, 500), lastName: 'Eins' }),
      makeRegistration('r2', { startNumber: 2, startTime: at(10, 0, 1), lastName: 'Zwei' }),
    ];
    const { handlers } = setup(fractional);
    renderAdmin(ROUTE, handlers);
    expect((await tableRows()).map((row) => row[1])).toEqual(['10:00:00,500', '10:00:01,000']);
  });
});

describe('errors of the server', () => {
  async function submitValid(user: ReturnType<typeof userEvent.setup>) {
    await form();
    setStart('2027-05-15T10:00');
    await user.type(interval(), '30');
    await user.click(screen.getByRole('button', { name: 'Startliste erzeugen' }));
  }

  it('shows a missing start interval at the interval field', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['POST /api/events/e1/start-list'] = failure(400, 'start_interval_required');
    renderAdmin(ROUTE, handlers);
    await submitValid(user);
    const summary = await screen.findByRole('alert');
    expect(summary.textContent).toContain(
      'Startintervall (Sekunden): Legen Sie ein Startintervall fest.',
    );
    expect(interval().getAttribute('aria-invalid')).toBe('true');
    // The entries stay, so nothing is typed twice.
    expect((firstStartTime() as HTMLInputElement).value).toBe('2027-05-15T10:00');
  });

  it('shows a missing first start time at its field', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['POST /api/events/e1/start-list'] = failure(400, 'first_start_time_required');
    renderAdmin(ROUTE, handlers);
    await submitValid(user);
    const summary = await screen.findByRole('alert');
    expect(summary.textContent).toContain('Erste Startzeit: Geben Sie die erste Startzeit an.');
    expect(firstStartTime().getAttribute('aria-invalid')).toBe('true');
  });

  it('names each field the server rejects as invalid', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['POST /api/events/e1/start-list'] = failure(400, 'validation_error', {
      fields: [
        { field: 'startInterval', message: 'must be >= 1' },
        { field: 'firstStartNumber', message: 'must be integer' },
      ],
    });
    renderAdmin(ROUTE, handlers);
    await submitValid(user);
    const summary = await screen.findByRole('alert');
    expect(summary.textContent).toContain(
      'Startintervall (Sekunden): Der Wert muss mindestens 1 sein.',
    );
    expect(summary.textContent).toContain('Erste Startnummer: Bitte geben Sie eine ganze Zahl an.');
    expect(interval().getAttribute('aria-invalid')).toBe('true');
    expect(firstStartNumber().getAttribute('aria-invalid')).toBe('true');
  });

  it('shows any other failure in the summary and lets the organizer try again', async () => {
    const user = userEvent.setup();
    const { handlers, posts } = setup();
    let answers = 0;
    const ok = handlers['POST /api/events/e1/start-list'] as (request: FakeRequest) => never;
    handlers['POST /api/events/e1/start-list'] = (request) =>
      answers++ === 0 ? failure(500, 'internal_error') : ok(request);
    renderAdmin(ROUTE, handlers);
    await submitValid(user);
    const summary = await screen.findByRole('alert');
    expect(summary.textContent).toContain('Es ist ein Fehler aufgetreten.');
    await waitFor(() => {
      expect(document.activeElement).toBe(summary);
    });
    expect(posts).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Startliste erzeugen' }));
    await screen.findByText(/Die Startliste wurde ergänzt/);
    expect(posts).toHaveLength(1);
    expect(screen.queryByText(/Es ist ein Fehler aufgetreten/)).toBeNull();
  });

  it('reports a server that cannot be reached', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['POST /api/events/e1/start-list'] = () => {
      throw new TypeError('Failed to fetch');
    };
    renderAdmin(ROUTE, handlers);
    await submitValid(user);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Der Server ist nicht erreichbar.',
    );
  });

  it('explains a failed load and offers to retry', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const list = handlers['GET /api/events/e1/registrations'] as () => never;
    let answers = 0;
    handlers['GET /api/events/e1/registrations'] = () =>
      answers++ === 0 ? failure(500, 'internal_error') : list();
    renderAdmin(ROUTE, handlers);
    expect(await screen.findByText('Die Daten konnten nicht geladen werden.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Startliste erzeugen' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await form()).toBeTruthy();
  });

  it('fails the load when the age groups cannot be read', async () => {
    const { handlers } = setup();
    handlers['GET /api/events/e1/age-groups'] = failure(403, 'forbidden');
    renderAdmin(ROUTE, handlers);
    expect(await screen.findByText('Die Daten konnten nicht geladen werden.')).toBeTruthy();
    expect(screen.getByText('Sie haben keine Berechtigung für diese Aktion.')).toBeTruthy();
  });

  it('shows a loading indicator while the data is on its way', async () => {
    const { handlers } = setup();
    const view = renderAdmin(ROUTE, handlers);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const list = view.api.registrations.list.bind(view.api.registrations);
    vi.spyOn(view.api.registrations, 'list').mockImplementation(async (...args) => {
      await gate;
      return list(...args);
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Startliste' })).toBeTruthy();
    expect(screen.getByRole('status').getAttribute('aria-label')).toContain('Wird geladen');
    expect(screen.getByRole('status').querySelectorAll('.skeleton').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Startliste erzeugen' })).toBeNull();
    release();
    expect(await form()).toBeTruthy();
  });
});

describe('texts and accessibility', () => {
  it('speaks English when the language is English', async () => {
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers, { locale: 'en' });
    expect(await screen.findByRole('button', { name: 'Generate start list' })).toBeTruthy();
    expect(
      screen.getByText('0 of 3 registrations have a start number and start time.'),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open print view' })).toBeTruthy();
  });

  it('has no accessibility violations (form)', async () => {
    const { handlers } = setup();
    const { container } = renderAdmin(ROUTE, handlers);
    await form();
    await expectNoA11yViolations(container);
  });

  it('has no accessibility violations (manual order, errors and list)', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { container } = renderAdmin(ROUTE, handlers);
    await form();
    await user.selectOptions(screen.getByLabelText('Reihenfolge'), 'manual');
    await user.click(screen.getByRole('button', { name: 'Startliste erzeugen' }));
    expect(screen.getByRole('alert')).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it('has no accessibility violations (regenerate with a filled list)', async () => {
    const { handlers } = setup([
      makeRegistration('r1', { startNumber: 1, startTime: at(10, 0), lastName: 'Eins' }),
      makeRegistration('r2', { lastName: 'Zwei' }),
    ]);
    const { container } = renderAdmin(ROUTE, handlers);
    await form();
    await tableRows();
    await expectNoA11yViolations(container);
  });
});

describe('print view (Req 4.7)', () => {
  const started = [
    makeRegistration('r2', {
      firstName: 'Bernd',
      lastName: 'Ärmel',
      ageGroupId: 'g2',
      startNumber: 2,
      startTime: at(10, 0, 30),
      participationStatus: 'DNS',
    }),
    makeRegistration('r1', {
      firstName: 'Anna',
      lastName: 'Müller',
      startNumber: 1,
      startTime: at(10, 0),
    }),
    makeRegistration('r3', { firstName: 'Carla', lastName: 'Zander' }),
  ];
  const printTable = () =>
    screen.findByRole('table', { name: 'Startliste: Zeitfahren Testhausen' });

  it('shows the title, the event and the start list in start order', async () => {
    const { handlers } = setup(started);
    renderAdmin(PRINT_ROUTE, handlers);
    const table = await printTable();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Startliste: Zeitfahren Testhausen' }),
    ).toBeTruthy();
    expect(screen.getByText(/15\. Mai 2027 · Testhausen/)).toBeTruthy();
    const rows = within(table).getAllByRole('row');
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['Startnr.', 'Startzeit', 'Name', 'Altersklasse', 'Status']);
    const cells = rows
      .slice(1)
      .map((row) => Array.from(row.children).map((cell) => cell.textContent));
    // Only registrations with a start number are listed, ordered by it; DNS is spelled out.
    expect(cells).toEqual([
      ['1', '10:00:00', 'Müller, Anna', 'W 30-39', ''],
      ['2', '10:00:30', 'Ärmel, Bernd', 'M 30-39', 'DNS (nicht gestartet)'],
    ]);
    await waitFor(() => expect(document.title).toContain('Startliste: Zeitfahren Testhausen'));
  });

  it('hides the page chrome in print and keeps only the list', async () => {
    const { handlers } = setup(started, { unassignedCount: 1 });
    renderAdmin(PRINT_ROUTE, handlers);
    await printTable();
    const noPrint = (element: Element | null) => element?.closest('.no-print') != null;
    expect(noPrint(screen.getByRole('navigation', { name: 'Bereiche der Verwaltung' }))).toBe(true);
    expect(noPrint(screen.getByRole('navigation', { name: 'Bereiche der Veranstaltung' }))).toBe(
      true,
    );
    expect(noPrint(screen.getByRole('link', { name: 'Zurück zur Startliste' }))).toBe(true);
    expect(noPrint(screen.getByRole('button', { name: 'Drucken' }))).toBe(true);
    expect(noPrint(screen.getByText(/keine passende Altersklasse/))).toBe(true);
    // The heading and the table are what is printed.
    expect(noPrint(screen.getByRole('heading', { level: 1 }))).toBe(false);
    expect(noPrint(screen.getByRole('table'))).toBe(false);
  });

  it('links back to the start list and prints with the browser dialog', async () => {
    const user = userEvent.setup();
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const { handlers } = setup(started);
    renderAdmin(PRINT_ROUTE, handlers);
    await printTable();
    expect(screen.getByRole('link', { name: 'Zurück zur Startliste' }).getAttribute('href')).toBe(
      '/admin/events/e1/start-list',
    );
    await user.click(screen.getByRole('button', { name: 'Drucken' }));
    expect(print).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });

  it('opens from the link of the start list page', async () => {
    const user = userEvent.setup();
    const { handlers } = setup(started);
    renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('link', { name: 'Druckansicht öffnen' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Startliste: Zeitfahren Testhausen' }),
    ).toBeTruthy();
    expect(await printTable()).toBeTruthy();
  });

  it('says so when there is no start list yet', async () => {
    const { handlers } = setup([anna]);
    renderAdmin(PRINT_ROUTE, handlers);
    expect(await screen.findByText('Noch keine Startnummern vergeben.')).toBeTruthy();
  });

  it('explains a failed load and offers to retry', async () => {
    const user = userEvent.setup();
    const { handlers } = setup(started);
    const list = handlers['GET /api/events/e1/registrations'] as () => never;
    let answers = 0;
    handlers['GET /api/events/e1/registrations'] = () =>
      answers++ === 0 ? failure(500, 'internal_error') : list();
    renderAdmin(PRINT_ROUTE, handlers);
    expect(await screen.findByText('Die Daten konnten nicht geladen werden.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await printTable()).toBeTruthy();
  });

  it('has no accessibility violations', async () => {
    const { handlers } = setup(started);
    const { container } = renderAdmin(PRINT_ROUTE, handlers);
    await printTable();
    await expectNoA11yViolations(container);
  });
});
