import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { AgeGroup } from '../../../api';
import { expectNoA11yViolations } from '../../../test/axe';
import type { FakeHandler, FakeRequest } from '../../../test/fake-api';
import { AGE_GROUPS, failure, makeEvent, renderAdmin } from '../lib/test-fixtures';

const ROUTE = '/admin/events/e1/age-groups';

const TEMPLATES = [
  {
    id: 'ten-year',
    name: 'Ten-year bands',
    ageGroups: [{ name: 'M 20-29', genderFilter: 'male', minValue: 20, maxValue: 29 }],
  },
  { id: 'special-club', name: 'Vereinsklassen', ageGroups: [] },
];

const group = (overrides: Partial<AgeGroup> & Pick<AgeGroup, 'id' | 'name'>): AgeGroup => ({
  eventId: 'e1',
  genderFilter: 'any',
  minValue: 18,
  maxValue: 29,
  ...overrides,
});

/** A fake server whose age groups change when the page saves, edits or deletes one. */
function setup(initial: readonly AgeGroup[] = AGE_GROUPS) {
  const state = { groups: [...initial] };
  const handlers: Record<string, FakeHandler> = {
    'GET /api/events/e1': () => ({ body: { event: makeEvent() } }),
    'GET /api/events/e1/age-groups': () => ({ body: { ageGroups: state.groups } }),
    'GET /api/age-group-templates': { body: { templates: TEMPLATES } },
    'POST /api/events/e1/age-groups': (request: FakeRequest) => {
      const input = request.body as AgeGroup;
      const created = { ...input, id: `g${state.groups.length + 1}`, eventId: 'e1' };
      state.groups.push(created);
      return { status: 201, body: { ageGroup: created, reassigned: 2 } };
    },
  };
  return { state, handlers };
}

const table = () => screen.findByRole('table', { name: 'Altersklassen der Veranstaltung' });
const bodyRows = async () =>
  within(await table())
    .getAllByRole('row')
    .slice(1);
const names = async () =>
  (await bodyRows()).map((row) => within(row).getAllByRole('rowheader')[0]?.textContent);
const dialog = (name: string) => screen.findByRole('dialog', { name });

describe('age group list (Req 3.1)', () => {
  it('lists name, gender filter and limits of each age group', async () => {
    renderAdmin(ROUTE, setup().handlers);
    expect(await names()).toEqual(['W 30-39', 'M 30-39']);
    const first = (await bodyRows())[0] as HTMLElement;
    const cells = within(first)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells.slice(0, 3)).toEqual(['weiblich', '30', '39']);
    expect(screen.getByRole('heading', { level: 1, name: 'Altersklassen' })).toBeTruthy();
  });

  it('names the age basis of the event (Req 3.6, 3.7)', async () => {
    renderAdmin(ROUTE, setup().handlers);
    expect(
      await screen.findByText(/Das Alter wird so berechnet: Alter am Veranstaltungstag/),
    ).toBeTruthy();
  });

  it('invites to add a group when there is none', async () => {
    renderAdmin(ROUTE, setup([]).handlers);
    expect(await screen.findByText(/Es gibt noch keine Altersklassen/)).toBeTruthy();
  });

  it('shows the loading state, then an error with a retry that loads the groups', async () => {
    const { handlers } = setup();
    let answers = 0;
    renderAdmin(ROUTE, {
      ...handlers,
      'GET /api/events/e1/age-groups': () =>
        answers++ === 0 ? failure(500, 'internal_error') : { body: { ageGroups: AGE_GROUPS } },
    });
    expect(await screen.findByText('Die Daten konnten nicht geladen werden.')).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await names()).toEqual(['W 30-39', 'M 30-39']);
  });

  it('shows a loading indicator until the groups arrive', async () => {
    const { container } = renderAdmin(ROUTE, setup().handlers);
    expect(await screen.findByText('Wird geladen …')).toBeTruthy();
    await table();
    expect(container.querySelector('.loading')).toBeNull();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderAdmin(ROUTE, setup().handlers);
    await table();
    await expectNoA11yViolations(container);
  });

  it('has no accessibility violations with the dialog open', async () => {
    const user = userEvent.setup();
    const { container } = renderAdmin(ROUTE, setup().handlers);
    await table();
    await user.click(screen.getByRole('button', { name: 'Altersklasse hinzufügen' }));
    await dialog('Altersklasse hinzufügen');
    await expectNoA11yViolations(container);
  });
});

describe('create an age group (Req 3.1, 3.2, 3.4)', () => {
  it('sends the entries and reports how many registrations were reassigned', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    await table();
    await user.click(screen.getByRole('button', { name: 'Altersklasse hinzufügen' }));
    const form = within(await dialog('Altersklasse hinzufügen'));
    await user.type(form.getByLabelText(/^Name/), '  M 40-49 ');
    await user.selectOptions(form.getByLabelText('Geschlecht'), 'male');
    await user.type(form.getByLabelText(/Alter von/), '40');
    await user.type(form.getByLabelText(/Alter bis/), '49');
    await user.click(form.getByRole('button', { name: 'Speichern' }));

    expect(await screen.findByText(/2 Anmeldungen wurden neu zugeordnet/)).toBeTruthy();
    const post = calls.find((call) => call.method === 'POST');
    expect(post?.path).toBe('/api/events/e1/age-groups');
    expect(post?.body).toEqual({
      name: 'M 40-49',
      genderFilter: 'male',
      minValue: 40,
      maxValue: 49,
    });
    expect(await names()).toEqual(['W 30-39', 'M 30-39', 'M 40-49']);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('refuses an empty form without asking the server', async () => {
    const user = userEvent.setup();
    const { calls } = renderAdmin(ROUTE, setup().handlers);
    await table();
    await user.click(screen.getByRole('button', { name: 'Altersklasse hinzufügen' }));
    const form = within(await dialog('Altersklasse hinzufügen'));
    await user.click(form.getByRole('button', { name: 'Speichern' }));
    expect(await form.findByRole('alert')).toBeTruthy();
    expect(form.getAllByText('Bitte füllen Sie dieses Feld aus.').length).toBeGreaterThanOrEqual(3);
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('refuses a minimum above the maximum at the field (Req 3.2)', async () => {
    const user = userEvent.setup();
    const { calls } = renderAdmin(ROUTE, setup().handlers);
    await table();
    await user.click(screen.getByRole('button', { name: 'Altersklasse hinzufügen' }));
    const form = within(await dialog('Altersklasse hinzufügen'));
    await user.type(form.getByLabelText(/^Name/), 'Falsch');
    await user.type(form.getByLabelText(/Alter von/), '50');
    await user.type(form.getByLabelText(/Alter bis/), '40');
    await user.click(form.getByRole('button', { name: 'Speichern' }));
    const minField = form.getByLabelText(/Alter von/);
    await waitFor(() => {
      expect(minField.getAttribute('aria-invalid')).toBe('true');
    });
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('shows the validation errors of the server at their fields', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    renderAdmin(ROUTE, {
      ...handlers,
      'POST /api/events/e1/age-groups': failure(400, 'validation_error', {
        fields: [
          { field: 'name', message: 'must match pattern "\\S"' },
          { field: 'maxValue', message: 'must be <= 3000' },
        ],
      }),
    });
    await table();
    await user.click(screen.getByRole('button', { name: 'Altersklasse hinzufügen' }));
    const form = within(await dialog('Altersklasse hinzufügen'));
    await user.type(form.getByLabelText(/^Name/), 'X');
    await user.type(form.getByLabelText(/Alter von/), '1');
    await user.type(form.getByLabelText(/Alter bis/), '2');
    await user.click(form.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(form.getByLabelText(/^Name/).getAttribute('aria-invalid')).toBe('true');
    });
    expect(form.getByLabelText(/Alter bis/).getAttribute('aria-invalid')).toBe('true');
    expect(form.getByLabelText(/Alter von/).getAttribute('aria-invalid')).not.toBe('true');
    expect(form.getByRole('link', { name: /Alter bis \(Jahre\): .*3000/ })).toBeTruthy();
    // The dialog stays open so the organizer can correct the entries.
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('shows a failure without field as a message of the form', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    renderAdmin(ROUTE, {
      ...handlers,
      'POST /api/events/e1/age-groups': failure(403, 'forbidden'),
    });
    await table();
    await user.click(screen.getByRole('button', { name: 'Altersklasse hinzufügen' }));
    const form = within(await dialog('Altersklasse hinzufügen'));
    await user.type(form.getByLabelText(/^Name/), 'X');
    await user.type(form.getByLabelText(/Alter von/), '1');
    await user.type(form.getByLabelText(/Alter bis/), '2');
    await user.click(form.getByRole('button', { name: 'Speichern' }));
    expect(await form.findByText('Sie haben keine Berechtigung für diese Aktion.')).toBeTruthy();
  });
});

describe('overlap warning (Req 3.3)', () => {
  const clash = group({
    id: 'g2',
    name: 'M 30-39',
    genderFilter: 'male',
    minValue: 30,
    maxValue: 39,
  });

  it('warns about the overlapping group and saves only after confirmation', async () => {
    const user = userEvent.setup();
    const { handlers, state } = setup();
    const { calls } = renderAdmin(ROUTE, {
      ...handlers,
      'POST /api/events/e1/age-groups': (request) => {
        const body = request.body as AgeGroup & { confirmOverlap?: boolean };
        if (body.confirmOverlap !== true)
          return failure(409, 'age_group_overlap', { overlaps: [clash] });
        const created = { ...body, id: 'g3', eventId: 'e1' };
        state.groups.push(created);
        return { status: 201, body: { ageGroup: created, reassigned: 0 } };
      },
    });
    await table();
    await user.click(screen.getByRole('button', { name: 'Altersklasse hinzufügen' }));
    const form = within(await dialog('Altersklasse hinzufügen'));
    await user.type(form.getByLabelText(/^Name/), 'M 35-44');
    await user.selectOptions(form.getByLabelText('Geschlecht'), 'male');
    await user.type(form.getByLabelText(/Alter von/), '35');
    await user.type(form.getByLabelText(/Alter bis/), '44');
    await user.click(form.getByRole('button', { name: 'Speichern' }));

    expect(await form.findByText('Überschneidung')).toBeTruthy();
    expect(form.getByText('M 30-39 (30 bis 39 Jahre)')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
    expect(state.groups).toHaveLength(2);

    await user.click(form.getByRole('button', { name: 'Trotzdem speichern' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    const posts = calls.filter((call) => call.method === 'POST');
    expect(posts).toHaveLength(2);
    expect(posts[1]?.body).toMatchObject({ name: 'M 35-44', confirmOverlap: true });
    expect(await names()).toEqual(['W 30-39', 'M 30-39', 'M 35-44']);
  });

  it('withdraws the warning when an entry changes, so the next save asks again', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, {
      ...handlers,
      'POST /api/events/e1/age-groups': failure(409, 'age_group_overlap', { overlaps: [clash] }),
    });
    await table();
    await user.click(screen.getByRole('button', { name: 'Altersklasse hinzufügen' }));
    const form = within(await dialog('Altersklasse hinzufügen'));
    await user.type(form.getByLabelText(/^Name/), 'M 35-44');
    await user.type(form.getByLabelText(/Alter von/), '35');
    await user.type(form.getByLabelText(/Alter bis/), '44');
    await user.click(form.getByRole('button', { name: 'Speichern' }));
    await form.findByText('Überschneidung');

    await user.clear(form.getByLabelText(/Alter von/));
    await user.type(form.getByLabelText(/Alter von/), '36');
    expect(form.queryByText('Überschneidung')).toBeNull();
    await user.click(form.getByRole('button', { name: 'Speichern' }));
    await form.findByText('Überschneidung');
    const posts = calls.filter((call) => call.method === 'POST');
    expect(posts[1]?.body).not.toHaveProperty('confirmOverlap');
  });
});

describe('edit an age group (Req 3.4)', () => {
  it('sends the changed entries to the group and shows the reassignment', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, {
      ...handlers,
      'PATCH /api/events/e1/age-groups/g1': (request) => ({
        body: {
          ageGroup: { ...AGE_GROUPS[0], ...(request.body as object) },
          reassigned: 1,
        },
      }),
    });
    await table();
    await user.click(screen.getByRole('button', { name: 'Altersklasse W 30-39 bearbeiten' }));
    const form = within(await dialog('Altersklasse bearbeiten'));
    expect((form.getByLabelText(/^Name/) as HTMLInputElement).value).toBe('W 30-39');
    expect((form.getByLabelText(/Alter von/) as HTMLInputElement).value).toBe('30');
    await user.clear(form.getByLabelText(/Alter bis/));
    await user.type(form.getByLabelText(/Alter bis/), '44');
    await user.click(form.getByRole('button', { name: 'Speichern' }));

    expect(await screen.findByText(/1 Anmeldung wurde neu zugeordnet/)).toBeTruthy();
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({
      name: 'W 30-39',
      genderFilter: 'female',
      minValue: 30,
      maxValue: 44,
    });
  });
});

describe('delete an age group (Req 3.4)', () => {
  it('asks first, then deletes and reports the reassignment', async () => {
    const user = userEvent.setup();
    const { handlers, state } = setup();
    const { calls } = renderAdmin(ROUTE, {
      ...handlers,
      'DELETE /api/events/e1/age-groups/g2': () => {
        state.groups = state.groups.filter((g) => g.id !== 'g2');
        return { body: { reassigned: 3 } };
      },
    });
    await table();
    await user.click(screen.getByRole('button', { name: 'Altersklasse M 30-39 löschen' }));
    const confirm = within(await dialog('Altersklasse „M 30-39“ löschen?'));
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
    await user.click(confirm.getByRole('button', { name: 'Löschen' }));

    expect(
      await screen.findByText(
        'Die Altersklasse „M 30-39“ wurde gelöscht. 3 Anmeldungen wurden neu zugeordnet.',
      ),
    ).toBeTruthy();
    expect(await names()).toEqual(['W 30-39']);
  });

  it('keeps the group when the organizer cancels', async () => {
    const user = userEvent.setup();
    const { calls } = renderAdmin(ROUTE, setup().handlers);
    await table();
    await user.click(screen.getByRole('button', { name: 'Altersklasse M 30-39 löschen' }));
    const confirm = within(await dialog('Altersklasse „M 30-39“ löschen?'));
    await user.click(confirm.getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
    expect(await names()).toEqual(['W 30-39', 'M 30-39']);
  });

  it('shows the error of a failed delete', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    renderAdmin(ROUTE, {
      ...handlers,
      'DELETE /api/events/e1/age-groups/g2': failure(404, 'not_found'),
    });
    await table();
    await user.click(screen.getByRole('button', { name: 'Altersklasse M 30-39 löschen' }));
    await user.click(
      within(await dialog('Altersklasse „M 30-39“ löschen?')).getByRole('button', {
        name: 'Löschen',
      }),
    );
    expect(await screen.findByText('Der Eintrag wurde nicht gefunden.')).toBeTruthy();
  });
});

describe('age group templates (Req 3.5)', () => {
  const created = [
    group({ id: 'g9', name: 'M 20-29', genderFilter: 'male', minValue: 20, maxValue: 29 }),
  ];

  it('creates the groups of a template on an event without groups, without asking', async () => {
    const user = userEvent.setup();
    const { handlers, state } = setup([]);
    const { calls } = renderAdmin(ROUTE, {
      ...handlers,
      'POST /api/events/e1/age-groups/from-template': () => {
        state.groups.push(...created);
        return { status: 201, body: { ageGroups: created, overlaps: [], reassigned: 0 } };
      },
    });
    await screen.findByText(/Es gibt noch keine Altersklassen/);
    const apply = screen.getByRole('button', { name: 'Vorlage anwenden' });
    expect(apply.hasAttribute('disabled')).toBe(true);
    // The server's name is replaced by the translated one; an unknown template keeps its name.
    const select = screen.getByLabelText('Vorlage');
    expect(within(select).getByRole('option', { name: 'Zehnjahresgruppen' })).toBeTruthy();
    expect(within(select).getByRole('option', { name: 'Vereinsklassen' })).toBeTruthy();
    await user.selectOptions(select, 'ten-year');
    await user.click(apply);

    expect(
      await screen.findByText('Die Vorlage wurde angewendet: 1 Altersklasse angelegt.'),
    ).toBeTruthy();
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ templateId: 'ten-year' });
    expect(await names()).toEqual(['M 20-29']);
  });

  it('asks before adding a template to existing groups and warns about overlaps', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, {
      ...handlers,
      'POST /api/events/e1/age-groups/from-template': {
        status: 201,
        body: { ageGroups: created, overlaps: created, reassigned: 0 },
      },
    });
    await table();
    await user.selectOptions(screen.getByLabelText('Vorlage'), 'ten-year');
    await user.click(screen.getByRole('button', { name: 'Vorlage anwenden' }));
    const ask = within(await dialog('Vorlage zu den vorhandenen Altersklassen hinzufügen?'));
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    await user.click(ask.getByRole('button', { name: 'Vorlage anwenden' }));

    expect(await screen.findByText(/1 Altersklassen überschneiden sich mit anderen/)).toBeTruthy();
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });

  it('shows the error when the template cannot be applied', async () => {
    const user = userEvent.setup();
    const { handlers } = setup([]);
    renderAdmin(ROUTE, {
      ...handlers,
      'POST /api/events/e1/age-groups/from-template': failure(404, 'not_found'),
    });
    await screen.findByText(/Es gibt noch keine Altersklassen/);
    await user.selectOptions(screen.getByLabelText('Vorlage'), 'special-club');
    await user.click(screen.getByRole('button', { name: 'Vorlage anwenden' }));
    expect(await screen.findByText('Der Eintrag wurde nicht gefunden.')).toBeTruthy();
  });
});
