import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EventView } from '../../../api';
import { expectNoA11yViolations } from '../../../test/axe';
import type { FakeHandler, FakeRequest } from '../../../test/fake-api';
import { failure, makeEvent, renderAdmin } from '../lib/test-fixtures';

const ROUTE = '/admin/events/e1/results';

/** A fake server whose event changes with the calls of the page. */
function setup(initial: Partial<EventView> = {}) {
  const state = { event: makeEvent(initial) };
  const change = (patch: Partial<EventView>) => () => {
    state.event = { ...state.event, ...patch };
    return { body: { event: state.event } };
  };
  const handlers: Record<string, FakeHandler> = {
    'GET /api/events/e1': () => ({ body: { event: state.event } }),
    'POST /api/events/e1/results/publish': change({ resultsPublished: true }),
    'POST /api/events/e1/results/unpublish': change({ resultsPublished: false }),
    'PUT /api/events/e1/access-password': change({ hasAccessPassword: true }),
    'DELETE /api/events/e1/access-password': change({ hasAccessPassword: false }),
    'PATCH /api/events/e1': (request: FakeRequest) => {
      state.event = { ...state.event, ...(request.body as Partial<EventView>) };
      return { body: { event: state.event } };
    },
  };
  return { state, handlers };
}

const heading = () => screen.findByRole('heading', { level: 1, name: 'Ergebnisse' });
const dialog = (name: string) => screen.findByRole('dialog', { name });

describe('results page: rendering (Req 7.4, 7.5)', () => {
  it('shows the status of the publication and the public address', async () => {
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers);
    await heading();
    expect(screen.getByText(/Die Ergebnisse sind nicht veröffentlicht\./)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ergebnisse veröffentlichen' })).toBeTruthy();
    const link = screen.getByRole('link', { name: /\/events\/e1\/results$/ });
    expect(link.getAttribute('href')).toBe('/events/e1/results');
    expect(screen.getByRole('link', { name: 'Ergebnisanzeige öffnen' }).getAttribute('href')).toBe(
      '/events/e1/scoreboard',
    );
    await waitFor(() => expect(document.title).toContain('Ergebnisse'));
  });

  it('offers to withdraw results that are published', async () => {
    const { handlers } = setup({ resultsPublished: true });
    renderAdmin(ROUTE, handlers);
    await heading();
    expect(screen.getByText(/Die Ergebnisse sind veröffentlicht\./)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Veröffentlichung zurücknehmen' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ergebnisse veröffentlichen' })).toBeNull();
  });

  it('is shown in English', async () => {
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers, { locale: 'en' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Results' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Publish results' })).toBeTruthy();
  });

  it('shows the loading state and then a failed load with a retry', async () => {
    let answers = 0;
    const { handlers } = setup();
    renderAdmin(ROUTE, {
      ...handlers,
      'GET /api/events/e1': () =>
        answers++ === 0 ? failure(500, 'internal_error') : { body: { event: makeEvent() } },
    });
    expect(screen.getByRole('status')).toBeTruthy();
    expect(await screen.findByText('Die Daten konnten nicht geladen werden.')).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    await heading();
  });

  it('has no accessibility violations', async () => {
    const { handlers } = setup({ hasAccessPassword: true, resultsPublished: true });
    const { container } = renderAdmin(ROUTE, handlers);
    await heading();
    await expectNoA11yViolations(container);
  });
});

describe('publishing (Req 7.4, 7.5)', () => {
  it('publishes the results with one click', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('button', { name: 'Ergebnisse veröffentlichen' }));
    expect(await screen.findByText('Die Ergebnisse sind jetzt veröffentlicht.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/results/publish'))).toBe(
      true,
    );
    expect(screen.getByText(/Die Ergebnisse sind veröffentlicht\./)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Veröffentlichung zurücknehmen' })).toBeTruthy();
  });

  it('asks before it withdraws the publication, and cancel changes nothing', async () => {
    const user = userEvent.setup();
    const { handlers } = setup({ resultsPublished: true });
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('button', { name: 'Veröffentlichung zurücknehmen' }));
    const ask = within(await dialog('Veröffentlichung zurücknehmen?'));
    await user.click(ask.getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(calls.some((c) => c.path.endsWith('/unpublish'))).toBe(false);
  });

  it('withdraws the publication after the confirmation', async () => {
    const user = userEvent.setup();
    const { handlers } = setup({ resultsPublished: true });
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('button', { name: 'Veröffentlichung zurücknehmen' }));
    const ask = within(await dialog('Veröffentlichung zurücknehmen?'));
    await user.click(ask.getByRole('button', { name: 'Veröffentlichung zurücknehmen' }));
    expect(await screen.findByText('Die Ergebnisse sind nicht mehr öffentlich.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/results/unpublish'))).toBe(
      true,
    );
    expect(await screen.findByRole('button', { name: 'Ergebnisse veröffentlichen' })).toBeTruthy();
  });

  it('explains a failed publication and keeps the state', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['POST /api/events/e1/results/publish'] = failure(403, 'forbidden');
    renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('button', { name: 'Ergebnisse veröffentlichen' }));
    const alert = await screen.findByText('Sie haben keine Berechtigung für diese Aktion.');
    expect(alert).toBeTruthy();
    expect(screen.getByText(/Die Ergebnisse sind nicht veröffentlicht\./)).toBeTruthy();
    // The button can be used again.
    expect(
      (screen.getByRole('button', { name: 'Ergebnisse veröffentlichen' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });
});

describe('abbreviated names (Req 7.9)', () => {
  it('saves the display option', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    const box = await screen.findByRole('checkbox', { name: /Namen abgekürzt anzeigen/ });
    expect((box as HTMLInputElement).checked).toBe(false);
    await user.click(box);
    await user.click(screen.getAllByRole('button', { name: 'Speichern' })[0] as HTMLElement);
    expect(await screen.findByText('Die Einstellung wurde gespeichert.')).toBeTruthy();
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.body).toEqual({ abbreviateNames: true });
  });

  it('starts with the stored value and can switch the option off', async () => {
    const user = userEvent.setup();
    const { handlers } = setup({ abbreviateNames: true });
    const { calls } = renderAdmin(ROUTE, handlers);
    const box = await screen.findByRole('checkbox', { name: /Namen abgekürzt anzeigen/ });
    expect((box as HTMLInputElement).checked).toBe(true);
    await user.click(box);
    await user.click(screen.getAllByRole('button', { name: 'Speichern' })[0] as HTMLElement);
    await screen.findByText('Die Einstellung wurde gespeichert.');
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ abbreviateNames: false });
  });

  it('shows a failed save as an error message', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['PATCH /api/events/e1'] = failure(500, 'internal_error');
    renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('checkbox', { name: /Namen abgekürzt anzeigen/ }));
    await user.click(screen.getAllByRole('button', { name: 'Speichern' })[0] as HTMLElement);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('Die Einstellung wurde gespeichert.')).toBeNull();
  });
});

describe('access password (Req 8.1, 8.5, 8.6)', () => {
  it('sets a password, sends it as JSON and clears the field', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    expect(await screen.findByText('Die Ergebnisseite hat keinen Passwortschutz.')).toBeTruthy();
    const field = screen.getByLabelText('Passwort');
    expect(field.getAttribute('type')).toBe('password');
    expect(screen.queryByRole('button', { name: 'Passwortschutz entfernen' })).toBeNull();
    await user.type(field, 'geheim-1');
    await user.click(screen.getByRole('button', { name: 'Passwort setzen' }));

    expect(await screen.findByText(/Das Passwort wurde gespeichert\./)).toBeTruthy();
    const put = calls.find((c) => c.method === 'PUT');
    expect(put?.path).toBe('/api/events/e1/access-password');
    expect(put?.body).toEqual({ password: 'geheim-1' });
    expect(screen.getByText('Die Ergebnisseite ist durch ein Passwort geschützt.')).toBeTruthy();
    // The new state offers to change or remove it; the typed password is gone from the field.
    expect(screen.getByRole('button', { name: 'Passwort ändern' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Passwortschutz entfernen' })).toBeTruthy();
    expect((screen.getByLabelText('Neues Passwort') as HTMLInputElement).value).toBe('');
  });

  it('changes an existing password', async () => {
    const user = userEvent.setup();
    const { handlers } = setup({ hasAccessPassword: true });
    const { calls } = renderAdmin(ROUTE, handlers);
    await screen.findByText('Die Ergebnisseite ist durch ein Passwort geschützt.');
    await user.type(screen.getByLabelText('Neues Passwort'), 'anderes-pw');
    await user.click(screen.getByRole('button', { name: 'Passwort ändern' }));
    await screen.findByText(/Das Passwort wurde gespeichert\./);
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ password: 'anderes-pw' });
  });

  it('rejects a password that is too short before it asks the server', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.type(await screen.findByLabelText('Passwort'), 'abc');
    await user.click(screen.getByRole('button', { name: 'Passwort setzen' }));

    const summary = await screen.findByRole('alert');
    expect(within(summary).getByRole('link').textContent).toBe(
      'Passwort: Bitte geben Sie mindestens 8 Zeichen ein.',
    );
    const input = screen.getByLabelText('Passwort');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    await waitFor(() => {
      expect(document.activeElement).toBe(summary);
    });
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);

    // The link of the summary moves focus to the field (WCAG 3.3.1).
    await user.click(within(summary).getByRole('link'));
    expect(document.activeElement).toBe(input);
  });

  it('rejects a password that is too long', async () => {
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    const field = await screen.findByLabelText('Passwort');
    // `type` would take a while for 257 characters.
    const user = userEvent.setup();
    await user.click(field);
    await user.paste('x'.repeat(257));
    await user.click(screen.getByRole('button', { name: 'Passwort setzen' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getAllByText(/höchstens 256 Zeichen/).length).toBeGreaterThan(0);
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('words a validation error of the server at the field', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['PUT /api/events/e1/access-password'] = failure(400, 'validation_error', {
      fields: [{ field: 'password', message: 'must NOT have fewer than 8 characters' }],
    });
    renderAdmin(ROUTE, handlers);
    await user.type(await screen.findByLabelText('Passwort'), 'abcd1234');
    await user.click(screen.getByRole('button', { name: 'Passwort setzen' }));
    const summary = await screen.findByRole('alert');
    expect(within(summary).getByRole('link').textContent).toBe(
      'Passwort: Bitte geben Sie mindestens 8 Zeichen ein.',
    );
    expect(screen.getByLabelText('Passwort').getAttribute('aria-invalid')).toBe('true');
    // The typed text stays so that the organizer can correct it.
    expect((screen.getByLabelText('Passwort') as HTMLInputElement).value).toBe('abcd1234');
  });

  it('names the new-password field in the summary while a password is set', async () => {
    const user = userEvent.setup();
    const { handlers } = setup({ hasAccessPassword: true });
    renderAdmin(ROUTE, handlers);
    await user.type(await screen.findByLabelText('Neues Passwort'), 'abc');
    await user.click(screen.getByRole('button', { name: 'Passwort ändern' }));
    const summary = await screen.findByRole('alert');
    expect(within(summary).getByRole('link').textContent).toMatch(/^Neues Passwort: /);
  });

  it('shows a failure without a field (server down) at the field as well', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['PUT /api/events/e1/access-password'] = failure(403, 'forbidden');
    renderAdmin(ROUTE, handlers);
    await user.type(await screen.findByLabelText('Passwort'), 'abcd1234');
    await user.click(screen.getByRole('button', { name: 'Passwort setzen' }));
    const summary = await screen.findByRole('alert');
    expect(summary.textContent).toContain('Sie haben keine Berechtigung für diese Aktion.');
  });

  it('removes the password after the confirmation and moves focus to the message', async () => {
    const user = userEvent.setup();
    const { handlers } = setup({ hasAccessPassword: true });
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('button', { name: 'Passwortschutz entfernen' }));
    const ask = within(await dialog('Passwortschutz entfernen?'));
    await user.click(ask.getByRole('button', { name: 'Passwortschutz entfernen' }));

    const done = await screen.findByText('Der Passwortschutz wurde entfernt.');
    expect(calls.some((c) => c.method === 'DELETE' && c.path.endsWith('/access-password'))).toBe(
      true,
    );
    expect(screen.getByText('Die Ergebnisseite hat keinen Passwortschutz.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Passwortschutz entfernen' })).toBeNull();
    // The button that opened the dialog is gone, so focus goes to the message.
    await waitFor(() => {
      expect(document.activeElement).toBe(done.closest('.admin-notice'));
    });
  });

  it('keeps the password when the confirmation is cancelled', async () => {
    const user = userEvent.setup();
    const { handlers } = setup({ hasAccessPassword: true });
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('button', { name: 'Passwortschutz entfernen' }));
    const ask = within(await dialog('Passwortschutz entfernen?'));
    await user.click(ask.getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('explains a failed removal', async () => {
    const user = userEvent.setup();
    const { handlers } = setup({ hasAccessPassword: true });
    handlers['DELETE /api/events/e1/access-password'] = failure(500, 'internal_error');
    renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('button', { name: 'Passwortschutz entfernen' }));
    const ask = within(await dialog('Passwortschutz entfernen?'));
    await user.click(ask.getByRole('button', { name: 'Passwortschutz entfernen' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Die Ergebnisseite ist durch ein Passwort geschützt.')).toBeTruthy();
  });

  it('never prints the password or its hash', async () => {
    const { handlers } = setup({ hasAccessPassword: true });
    const { container } = renderAdmin(ROUTE, handlers);
    await screen.findByText('Die Ergebnisseite ist durch ein Passwort geschützt.');
    expect(container.textContent).not.toMatch(/accessPasswordHash|argon2/i);
  });

  it('has no accessibility violations with an error shown', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { container } = renderAdmin(ROUTE, handlers);
    await user.type(await screen.findByLabelText('Passwort'), 'abc');
    await user.click(screen.getByRole('button', { name: 'Passwort setzen' }));
    await screen.findByRole('alert');
    await expectNoA11yViolations(container);
  });
});

describe('exports (Req 7.7)', () => {
  const created: Blob[] = [];
  const clicked: string[] = [];
  const original = {
    create: URL.createObjectURL,
    revoke: URL.revokeObjectURL,
    click: HTMLAnchorElement.prototype.click,
  };

  beforeEach(() => {
    created.length = 0;
    clicked.length = 0;
    URL.createObjectURL = (blob: Blob) => {
      created.push(blob);
      return 'blob:test';
    };
    URL.revokeObjectURL = () => undefined;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      clicked.push(this.download);
    };
  });

  afterEach(() => {
    URL.createObjectURL = original.create;
    URL.revokeObjectURL = original.revoke;
    HTMLAnchorElement.prototype.click = original.click;
  });

  it('names the time resolution of the export', async () => {
    const { handlers } = setup({ timeResolution: 'seconds' });
    renderAdmin(ROUTE, handlers);
    expect(await screen.findByText(/Die Zeiten sind auf die Zeitauflösung/)).toBeTruthy();
  });

  it('downloads the CSV in the language of the page and saves it under the server name', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['GET /api/events/e1/results.csv'] = {
      body: 'rank,time',
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="results-e1.csv"',
      },
    };
    const { calls } = renderAdmin(ROUTE, handlers, { locale: 'en' });
    await user.click(await screen.findByRole('button', { name: 'Download results as CSV' }));
    await waitFor(() => {
      expect(clicked).toEqual(['results-e1.csv']);
    });
    expect(created).toHaveLength(1);
    const request = calls.find((c) => c.path === '/api/events/e1/results.csv');
    expect(request?.query.get('locale')).toBe('en');
  });

  it('downloads the PDF and uses a fallback name when the server sends none', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['GET /api/events/e1/results.pdf'] = {
      body: 'pdf',
      headers: { 'Content-Type': 'application/pdf' },
    };
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.click(
      await screen.findByRole('button', { name: 'Ergebnisse als PDF herunterladen' }),
    );
    await waitFor(() => {
      expect(clicked).toEqual(['results-e1.pdf']);
    });
    expect(calls.find((c) => c.path.endsWith('/results.pdf'))?.query.get('locale')).toBe('de');
  });

  it('explains a failed export instead of saving the error as a file', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['GET /api/events/e1/results.csv'] = failure(403, 'forbidden');
    renderAdmin(ROUTE, handlers);
    await user.click(
      await screen.findByRole('button', { name: 'Ergebnisse als CSV herunterladen' }),
    );
    expect(await screen.findByText('Sie haben keine Berechtigung für diese Aktion.')).toBeTruthy();
    expect(clicked).toEqual([]);
    expect(created).toHaveLength(0);
  });
});

describe('notifying participants (roadmap 3.2)', () => {
  it('sends the notification after the confirmation and reports the counts', async () => {
    const user = userEvent.setup();
    const { handlers } = setup({ resultsPublished: true });
    handlers['POST /api/events/e1/results/notify'] = {
      body: { sent: 2, skipped: 1, failed: 0 },
    };
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('button', { name: 'Benachrichtigung senden' }));
    const ask = within(await dialog('Benachrichtigung senden?'));
    await user.click(ask.getByRole('button', { name: 'Benachrichtigung senden' }));
    expect(
      await screen.findByText('Benachrichtigung: 2 gesendet, 1 übersprungen, 0 fehlgeschlagen.'),
    ).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/results/notify'))).toBe(true);
  });

  it('is only offered while the results are published', async () => {
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers);
    const button = (await screen.findByRole('button', {
      name: 'Benachrichtigung senden',
    })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText('Veröffentlichen Sie zuerst die Ergebnisse.')).toBeTruthy();
  });

  it('shows a failure and no counts', async () => {
    const user = userEvent.setup();
    const { handlers } = setup({ resultsPublished: true });
    handlers['POST /api/events/e1/results/notify'] = failure(500, 'internal_error');
    renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('button', { name: 'Benachrichtigung senden' }));
    const ask = within(await dialog('Benachrichtigung senden?'));
    await user.click(ask.getByRole('button', { name: 'Benachrichtigung senden' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText(/Benachrichtigung: \d/)).toBeNull();
  });
});
