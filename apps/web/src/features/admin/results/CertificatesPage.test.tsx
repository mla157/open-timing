import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventView } from '../../../api';
import { expectNoA11yViolations } from '../../../test/axe';
import type { FakeHandler, FakeRequest } from '../../../test/fake-api';
import { failure, makeEvent, renderAdmin } from '../lib/test-fixtures';
import { CERTIFICATE_PLACEHOLDERS, MAX_IMAGE_BYTES, MAX_TEMPLATE_LENGTH } from './CertificatesPage';

const ROUTE = '/admin/events/e1/certificates';

/** A fake server whose event changes with the calls of the page. */
function setup(initial: Partial<EventView> = {}) {
  const state = { event: makeEvent(initial) };
  const handlers: Record<string, FakeHandler> = {
    'GET /api/events/e1': () => ({ body: { event: state.event } }),
    'PATCH /api/events/e1': (request: FakeRequest) => {
      const patch = request.body as Partial<EventView> & { certificateTemplate?: string | null };
      const { certificateTemplate, ...rest } = patch;
      state.event = { ...state.event, ...rest };
      if (certificateTemplate === null) delete state.event.certificateTemplate;
      else if (certificateTemplate !== undefined) {
        state.event.certificateTemplate = certificateTemplate;
      }
      return { body: { event: state.event } };
    },
    'PUT /api/events/e1/certificate-image': { status: 204 },
    'DELETE /api/events/e1/certificate-image': { status: 204 },
  };
  return { state, handlers };
}

const heading = () => screen.findByRole('heading', { level: 1, name: 'Urkunden' });
const section = (name: string) => within(screen.getByRole('region', { name }));
const image = () => screen.getByAltText('Aktuelles Bild der Urkunde');
const png = (name = 'logo.png', size = 10) =>
  new File([new Uint8Array(size)], name, { type: 'image/png' });

describe('certificates page: rendering (Req 9.4, 9.5, 9.7)', () => {
  it('shows the switch, the stored text and the placeholders', async () => {
    const { handlers } = setup({ certificateTemplate: 'Urkunde für {name}' });
    renderAdmin(ROUTE, handlers);
    await heading();
    expect(
      (
        screen.getByRole('checkbox', {
          name: /Urkunden für diese Veranstaltung anbieten/,
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
    expect((screen.getByLabelText('Text') as HTMLTextAreaElement).value).toBe('Urkunde für {name}');
    for (const placeholder of CERTIFICATE_PLACEHOLDERS) {
      expect(
        screen.getByRole('button', { name: `Platzhalter {${placeholder}} einfügen` }),
      ).toBeTruthy();
    }
    await waitFor(() => expect(document.title).toContain('Urkunden'));
  });

  it('is shown in English', async () => {
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers, { locale: 'en' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Certificates' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Insert placeholder {rank}' })).toBeTruthy();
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
    const { handlers } = setup({ certificateTemplate: '# Urkunde' });
    const { container } = renderAdmin(ROUTE, handlers);
    await heading();
    await expectNoA11yViolations(container);
  });
});

describe('switch (Req 9.7)', () => {
  it('turns certificates off', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.click(
      await screen.findByRole('checkbox', { name: /Urkunden für diese Veranstaltung anbieten/ }),
    );
    await user.click(section('Urkunden anbieten').getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Urkunden sind ausgeschaltet.')).toBeTruthy();
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ certificatesEnabled: false });
    // The combined PDF stays available, and the page says that visitors see no action.
    expect(await screen.findByText(/Urkunden sind ausgeschaltet: Besucher/)).toBeTruthy();
  });

  it('turns certificates on again', async () => {
    const user = userEvent.setup();
    const { handlers } = setup({ certificatesEnabled: false });
    const { calls } = renderAdmin(ROUTE, handlers);
    expect(await screen.findByText(/Urkunden sind ausgeschaltet: Besucher/)).toBeTruthy();
    await user.click(screen.getByRole('checkbox', { name: /Urkunden für diese Veranstaltung/ }));
    await user.click(section('Urkunden anbieten').getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Urkunden sind eingeschaltet.')).toBeTruthy();
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ certificatesEnabled: true });
    expect(screen.queryByText(/Urkunden sind ausgeschaltet: Besucher/)).toBeNull();
  });

  it('explains a failed save', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['PATCH /api/events/e1'] = failure(403, 'forbidden');
    renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('checkbox', { name: /Urkunden für diese/ }));
    await user.click(section('Urkunden anbieten').getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Sie haben keine Berechtigung für diese Aktion.')).toBeTruthy();
  });
});

describe('certificate text (Req 9.5)', () => {
  it('saves the text', async () => {
    const user = userEvent.setup();
    const { handlers, state } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByLabelText('Text'));
    await user.paste('# Urkunde\nDanke {firstName}!');
    await user.click(section('Text der Urkunde').getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Der Text der Urkunde wurde gespeichert.')).toBeTruthy();
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({
      certificateTemplate: '# Urkunde\nDanke {firstName}!',
    });
    expect(state.event.certificateTemplate).toBe('# Urkunde\nDanke {firstName}!');
  });

  it('inserts a placeholder at the cursor and keeps focus in the text', async () => {
    const user = userEvent.setup();
    const { handlers } = setup({ certificateTemplate: 'Platz  von' });
    renderAdmin(ROUTE, handlers);
    const text = (await screen.findByLabelText('Text')) as HTMLTextAreaElement;
    text.focus();
    text.setSelectionRange(6, 6);
    await user.click(screen.getByRole('button', { name: 'Platzhalter {rank} einfügen' }));
    await waitFor(() => {
      expect(text.value).toBe('Platz {rank} von');
    });
    expect(document.activeElement).toBe(text);
    expect(text.selectionStart).toBe('Platz {rank}'.length);
  });

  it('replaces the selected text with the placeholder', async () => {
    const user = userEvent.setup();
    const { handlers } = setup({ certificateTemplate: 'Hallo NAME' });
    renderAdmin(ROUTE, handlers);
    const text = (await screen.findByLabelText('Text')) as HTMLTextAreaElement;
    text.focus();
    text.setSelectionRange(6, 10);
    await user.click(screen.getByRole('button', { name: 'Platzhalter {name} einfügen' }));
    await waitFor(() => {
      expect(text.value).toBe('Hallo {name}');
    });
  });

  it('sends the saved text exactly, with placeholders', async () => {
    const user = userEvent.setup();
    const { handlers } = setup({ certificateTemplate: 'Zeit: ' });
    const { calls } = renderAdmin(ROUTE, handlers);
    await screen.findByLabelText('Text');
    await user.click(screen.getByRole('button', { name: 'Platzhalter {time} einfügen' }));
    await user.click(section('Text der Urkunde').getByRole('button', { name: 'Speichern' }));
    await screen.findByText('Der Text der Urkunde wurde gespeichert.');
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({
      certificateTemplate: 'Zeit: {time}',
    });
  });

  it('sends null for an empty text so that the default text is used', async () => {
    const user = userEvent.setup();
    const { handlers } = setup({ certificateTemplate: 'Alt' });
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.clear(await screen.findByLabelText('Text'));
    await user.click(section('Text der Urkunde').getByRole('button', { name: 'Speichern' }));
    await screen.findByText('Der Text der Urkunde wurde gespeichert.');
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ certificateTemplate: null });
  });

  it('restores the default text with one click', async () => {
    const user = userEvent.setup();
    const { handlers } = setup({ certificateTemplate: 'Eigener Text' });
    const { calls } = renderAdmin(ROUTE, handlers);
    await screen.findByLabelText('Text');
    await user.click(screen.getByRole('button', { name: 'Standardtext verwenden' }));
    expect(await screen.findByText('Die Urkunde verwendet wieder den Standardtext.')).toBeTruthy();
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ certificateTemplate: null });
    expect((screen.getByLabelText('Text') as HTMLTextAreaElement).value).toBe('');
  });

  it('keeps the text when restoring the default fails', async () => {
    const user = userEvent.setup();
    const { handlers } = setup({ certificateTemplate: 'Eigener Text' });
    handlers['PATCH /api/events/e1'] = failure(500, 'internal_error');
    renderAdmin(ROUTE, handlers);
    await screen.findByLabelText('Text');
    await user.click(screen.getByRole('button', { name: 'Standardtext verwenden' }));
    await screen.findByRole('alert');
    expect((screen.getByLabelText('Text') as HTMLTextAreaElement).value).toBe('Eigener Text');
  });

  it('rejects a text that is longer than the server accepts', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    const text = await screen.findByLabelText('Text');
    await user.click(text);
    await user.paste('x'.repeat(MAX_TEMPLATE_LENGTH + 1));
    await user.click(section('Text der Urkunde').getByRole('button', { name: 'Speichern' }));
    expect(
      await screen.findByText(`Bitte geben Sie höchstens ${MAX_TEMPLATE_LENGTH} Zeichen ein.`),
    ).toBeTruthy();
    expect(text.getAttribute('aria-invalid')).toBe('true');
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('accepts a text of exactly the maximum length', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByLabelText('Text'));
    await user.paste('x'.repeat(MAX_TEMPLATE_LENGTH));
    await user.click(section('Text der Urkunde').getByRole('button', { name: 'Speichern' }));
    await screen.findByText('Der Text der Urkunde wurde gespeichert.');
    expect(calls.some((c) => c.method === 'PATCH')).toBe(true);
  });

  it('shows a server error about the text', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['PATCH /api/events/e1'] = failure(400, 'validation_error', {
      fields: [
        { field: 'certificateTemplate', message: 'must NOT have more than 2000 characters' },
      ],
    });
    renderAdmin(ROUTE, handlers);
    await user.type(await screen.findByLabelText('Text'), 'abc');
    await user.click(section('Text der Urkunde').getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});

describe('template image (Req 9.4)', () => {
  const upload = async (
    user: ReturnType<typeof userEvent.setup>,
    file: File,
    kind?: 'Logo' | 'Hintergrundbild',
  ) => {
    await screen.findByLabelText('Bilddatei');
    if (kind !== undefined) await user.selectOptions(screen.getByLabelText('Verwendung'), kind);
    await user.upload(screen.getByLabelText('Bilddatei'), file);
    await user.click(screen.getByRole('button', { name: 'Bild hochladen' }));
  };

  it('asks the server for the stored image and starts without a verdict', async () => {
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers);
    await heading();
    expect(image().getAttribute('src')).toBe('/api/events/e1/certificate-image?v=0');
    expect(screen.queryByText('Es ist kein Bild hinterlegt.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bild entfernen' })).toBeNull();
  });

  it('says so when no image is stored', async () => {
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers);
    await heading();
    fireEvent.error(image());
    expect(await screen.findByText('Es ist kein Bild hinterlegt.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Bild entfernen' })).toBeNull();
  });

  it('shows a stored image and offers to remove it', async () => {
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers);
    await heading();
    fireEvent.load(image());
    expect(await screen.findByText('Dieses Bild wird für die Urkunden verwendet.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bild entfernen' })).toBeTruthy();
  });

  it('uploads a logo as the PNG itself, with its type and the kind', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { api, calls } = renderAdmin(ROUTE, handlers);
    const send = vi.spyOn(api.certificates, 'uploadImage');
    const file = png();
    await upload(user, file);

    expect(await screen.findByText('Das Logo wurde hochgeladen.')).toBeTruthy();
    expect(send).toHaveBeenCalledWith('e1', 'logo', file);
    const put = calls.find((c) => c.method === 'PUT' && c.path.endsWith('/certificate-image'));
    expect(put?.query.get('kind')).toBe('logo');
    // The preview is requested again, past the cache.
    expect(image().getAttribute('src')).toBe('/api/events/e1/certificate-image?v=1');
    fireEvent.load(image());
    expect(
      await screen.findByText('Dieses Bild wird für die Urkunden verwendet (als Logo).'),
    ).toBeTruthy();
  });

  it('uploads a JPEG as background image', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { api, calls } = renderAdmin(ROUTE, handlers);
    const send = vi.spyOn(api.certificates, 'uploadImage');
    const file = new File([new Uint8Array(5)], 'hintergrund.jpg', { type: 'image/jpeg' });
    await upload(user, file, 'Hintergrundbild');
    expect(await screen.findByText('Das Hintergrundbild wurde hochgeladen.')).toBeTruthy();
    expect(send).toHaveBeenCalledWith('e1', 'background', file);
    expect(
      calls
        .find((c) => c.method === 'PUT' && c.path.endsWith('/certificate-image'))
        ?.query.get('kind'),
    ).toBe('background');
  });

  it('accepts an image of exactly 2 MiB', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    await upload(user, png('gross.png', MAX_IMAGE_BYTES));
    await screen.findByText('Das Logo wurde hochgeladen.');
    expect(calls.some((c) => c.method === 'PUT')).toBe(true);
  });

  it('asks for a file before it sends anything', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('button', { name: 'Bild hochladen' }));
    expect(await screen.findByText('Bitte wählen Sie eine Bilddatei aus.')).toBeTruthy();
    expect(screen.getByLabelText('Bilddatei').getAttribute('aria-invalid')).toBe('true');
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('rejects a file that is not a PNG or JPEG (such as SVG)', async () => {
    // Without `applyAccept: false` the browser-like picker would drop the file silently.
    const user = userEvent.setup({ applyAccept: false });
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    await upload(user, new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' }));
    expect(await screen.findByText('Bitte wählen Sie ein PNG- oder JPEG-Bild.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('rejects an image above 2 MiB before it uploads it', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    await upload(user, png('riesig.png', MAX_IMAGE_BYTES + 1));
    expect(await screen.findByText('Das Bild ist größer als 2 MiB.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('clears the message when another file is chosen', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('button', { name: 'Bild hochladen' }));
    await screen.findByText('Bitte wählen Sie eine Bilddatei aus.');
    await user.upload(screen.getByLabelText('Bilddatei'), png());
    expect(screen.queryByText('Bitte wählen Sie eine Bilddatei aus.')).toBeNull();
  });

  it('words an image the server rejects at the file field', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['PUT /api/events/e1/certificate-image'] = failure(400, 'invalid_image');
    renderAdmin(ROUTE, handlers);
    await upload(user, png());
    expect(
      await screen.findByText('Das Bild ist ungültig. Erlaubt sind PNG und JPEG.'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Bilddatei').getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByText('Das Logo wurde hochgeladen.')).toBeNull();
  });

  it('words an image that the server finds too large', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['PUT /api/events/e1/certificate-image'] = failure(413, 'image_too_large');
    renderAdmin(ROUTE, handlers);
    await upload(user, png());
    expect(await screen.findByText('Das Bild ist zu groß (höchstens 2 MiB).')).toBeTruthy();
  });

  it('explains a missing permission', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['PUT /api/events/e1/certificate-image'] = failure(403, 'forbidden');
    renderAdmin(ROUTE, handlers);
    await upload(user, png());
    expect(await screen.findByText('Sie haben keine Berechtigung für diese Aktion.')).toBeTruthy();
  });

  it('removes the image after the confirmation and moves focus to the message', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    await heading();
    fireEvent.load(image());
    await user.click(await screen.findByRole('button', { name: 'Bild entfernen' }));
    const ask = within(await screen.findByRole('dialog', { name: 'Bild entfernen?' }));
    await user.click(ask.getByRole('button', { name: 'Bild entfernen' }));

    const done = await screen.findByText('Das Bild wurde entfernt.');
    expect(calls.some((c) => c.method === 'DELETE' && c.path.endsWith('/certificate-image'))).toBe(
      true,
    );
    expect(await screen.findByText('Es ist kein Bild hinterlegt.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Bild entfernen' })).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(done.closest('.admin-notice'));
    });
  });

  it('keeps the image when the confirmation is cancelled', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    await heading();
    fireEvent.load(image());
    await user.click(await screen.findByRole('button', { name: 'Bild entfernen' }));
    const ask = within(await screen.findByRole('dialog', { name: 'Bild entfernen?' }));
    await user.click(ask.getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(screen.getByRole('button', { name: 'Bild entfernen' })).toBeTruthy();
  });

  it('explains a failed removal', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['DELETE /api/events/e1/certificate-image'] = failure(500, 'internal_error');
    renderAdmin(ROUTE, handlers);
    await heading();
    fireEvent.load(image());
    await user.click(await screen.findByRole('button', { name: 'Bild entfernen' }));
    const ask = within(await screen.findByRole('dialog', { name: 'Bild entfernen?' }));
    await user.click(ask.getByRole('button', { name: 'Bild entfernen' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bild entfernen' })).toBeTruthy();
  });

  it('has no accessibility violations with an image and an error shown', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { container } = renderAdmin(ROUTE, handlers);
    await heading();
    fireEvent.load(image());
    await user.click(await screen.findByRole('button', { name: 'Bild hochladen' }));
    await screen.findByText('Bitte wählen Sie eine Bilddatei aus.');
    await expectNoA11yViolations(container);
  });
});

describe('combined PDF (Req 9.8)', () => {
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

  it('downloads all certificates in the language of the page', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['GET /api/events/e1/certificates.pdf'] = {
      body: 'pdf',
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename="certificates-e1.pdf"',
      },
    };
    const { calls } = renderAdmin(ROUTE, handlers, { locale: 'en' });
    await user.click(
      await screen.findByRole('button', { name: 'Download all certificates as PDF' }),
    );
    await waitFor(() => {
      expect(clicked).toEqual(['certificates-e1.pdf']);
    });
    expect(created).toHaveLength(1);
    expect(calls.find((c) => c.path.endsWith('/certificates.pdf'))?.query.get('locale')).toBe('en');
  });

  it('uses a fallback file name when the server sends none', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['GET /api/events/e1/certificates.pdf'] = {
      body: 'pdf',
      headers: { 'Content-Type': 'application/pdf' },
    };
    renderAdmin(ROUTE, handlers);
    await user.click(
      await screen.findByRole('button', { name: 'Alle Urkunden als PDF herunterladen' }),
    );
    await waitFor(() => {
      expect(clicked).toEqual(['certificates-e1.pdf']);
    });
  });

  it('says when nobody has a ranked result yet instead of saving an error file', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['GET /api/events/e1/certificates.pdf'] = failure(409, 'no_ranked_results');
    renderAdmin(ROUTE, handlers);
    await user.click(
      await screen.findByRole('button', { name: 'Alle Urkunden als PDF herunterladen' }),
    );
    expect(await screen.findByText('Es gibt noch keine gewerteten Ergebnisse.')).toBeTruthy();
    expect(clicked).toEqual([]);
    expect(created).toHaveLength(0);
  });
});

describe('certificate format (roadmap 3.4)', () => {
  it('saves the orientation of the certificate', async () => {
    const user = userEvent.setup();
    const { handlers, state } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    await heading();
    await user.selectOptions(screen.getByLabelText('Ausrichtung'), 'portrait');
    await user.click(section('Format').getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Das Format wurde gespeichert.')).toBeTruthy();
    expect(state.event.certificateLayout).toBe('portrait');
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({
      certificateLayout: 'portrait',
    });
  });
});
