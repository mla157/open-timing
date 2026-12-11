import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../../test/axe';
import { SETTINGS_STORAGE_KEY } from './settings';
import {
  ANNA,
  BEN,
  FakeEventSource,
  MemorySettings,
  START_OF_DAY,
  clockText,
  installFakeEventSource,
  makeEvent,
  renderPage,
  serverRecord,
} from './test-fixtures';

/** The device clock at a tap plus the offset that the fake server reports (20 ms). */
const TAP = START_OF_DAY + 20;

beforeEach(() => {
  installFakeEventSource();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const region = (name: string) => screen.getByRole('region', { name });
const input = () => screen.getByRole('textbox', { name: /^(Startnummer|Transponder-Code)/ });

/** Opens the page and waits until the clock offset is measured, so recorded times are corrected. */
async function openReady(options: Parameters<typeof renderPage>[0] = {}) {
  const page = await renderPage(options);
  await screen.findByRole('textbox', { name: /^Startnummer|^Start number/ });
  if (options.serverOffsetMs !== undefined || !('serverOffsetMs' in options)) {
    await screen.findByText(/Uhrabweichung|Clock offset/);
  }
  const stream = FakeEventSource.last;
  if (stream !== undefined) await stream.emit('open');
  return page;
}

describe('states of the page', () => {
  it('shows the loading state and then the view', async () => {
    await renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Zeitnahme' })).toBeTruthy();
    expect(screen.getByText('Zeitnahme wird geladen …')).toBeTruthy();
    expect(await screen.findByText('Zeitfahren Testhausen')).toBeTruthy();
    await waitFor(() =>
      expect(document.title).toBe('Zeitnahme – Zeitfahren Testhausen – open-timing'),
    );
  });

  it('says that the account has no grant for the event (403)', async () => {
    await renderPage({
      handlers: {
        'GET /api/events/e1': {
          status: 403,
          body: { error: 'forbidden', message: 'no grant' },
        },
      },
    });
    expect(await screen.findByText('Kein Zugriff auf diese Veranstaltung')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('says that the event does not exist (404) and links to the home page', async () => {
    await renderPage({
      handlers: {
        'GET /api/events/e1': { status: 404, body: { error: 'not_found', message: 'gone' } },
      },
    });
    expect(await screen.findByText('Veranstaltung nicht gefunden')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Zur Startseite' }).getAttribute('href')).toBe('/');
  });

  it('shows a failed load with a retry that loads again', async () => {
    const user = userEvent.setup();
    let answers = 0;
    const page = await renderPage({
      handlers: {
        'GET /api/events/e1/start-list': () =>
          answers++ === 0
            ? { status: 500, body: { error: 'internal_error', message: 'boom' } }
            : { body: { startList: [ANNA] } },
      },
    });
    expect(await screen.findByText('Die Zeitnahme konnte nicht geladen werden.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByRole('textbox', { name: /^Startnummer/ })).toBeTruthy();
    expect(page.calls.filter((c) => c.path === '/api/events/e1/start-list')).toHaveLength(2);
  });

  it('is shown in English', async () => {
    await renderPage({ locale: 'en' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Timekeeping' })).toBeTruthy();
    expect(await screen.findByRole('textbox', { name: /^Start number/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Record start' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Record finish' })).toBeTruthy();
    expect(screen.getByText('Station: Ziel')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Outdoor mode' })).toBeTruthy();
    await waitFor(() =>
      expect(document.title).toBe('Timekeeping – Zeitfahren Testhausen – open-timing'),
    );
  });
});

describe('station name (Req 18.3)', () => {
  it('asks for a station name on first use and goes on once it is saved', async () => {
    const user = userEvent.setup();
    const page = await renderPage({ station: false });
    const field = await screen.findByLabelText(/Stationsname/);
    // The focus move happens in an effect on mount, which may flush after the field appears.
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(screen.queryByRole('button', { name: 'Start erfassen' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Bitte geben Sie einen Stationsnamen ein.')).toBeTruthy();

    await user.type(field, 'Start');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Station: Start')).toBeTruthy();
    expect(await page.storage.getStation('e1')).toMatchObject({ stationName: 'Start' });
    expect(screen.getByRole('button', { name: 'Start erfassen' })).toBeTruthy();
  });

  it('does not ask again when the device has a station, and can rename it', async () => {
    const user = userEvent.setup();
    const page = await openReady({ station: 'Ziel 1' });
    expect(screen.queryByLabelText(/Stationsname/)).toBeNull();
    expect(screen.getByText('Station: Ziel 1')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Station umbenennen' }));
    const field = screen.getByLabelText(/Stationsname/);
    await user.clear(field);
    await user.type(field, 'Ziel 2');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Station: Ziel 2')).toBeTruthy();
    const station = await page.storage.getStation('e1');
    expect(station).toMatchObject({ stationId: 'station-1', stationName: 'Ziel 2' });
  });

  it('warns when the device cannot keep the queue (no IndexedDB)', async () => {
    const user = userEvent.setup();
    await renderPage({ station: false, defaultStorage: true });
    await user.type(await screen.findByLabelText(/Stationsname/), 'Ziel');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText(/kann Zeiten nicht dauerhaft speichern/)).toBeTruthy();
  });
});

describe('recording by key (Req 17.1 to 17.6)', () => {
  it('shows the participant while typing, records with Enter and clears the input', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    await user.keyboard('12');
    // Typed on the page without focus in the input (Req 17.1).
    expect((input() as HTMLInputElement).value).toBe('12');
    expect(screen.getByText('Anna Muster (Startnummer 12)')).toBeTruthy();
    expect(screen.getByText('Bisher 0 Zielzeiten gespeichert.')).toBeTruthy();

    await user.keyboard('{Enter}');
    const last = await screen.findByRole('region', { name: 'Zuletzt erfasst' });
    await within(last).findByText(clockText(TAP));
    expect(within(last).getByText('Startnummer 12, Anna Muster')).toBeTruthy();
    expect((input() as HTMLInputElement).value).toBe('');

    await waitFor(() => {
      expect(page.server.uploads).toHaveLength(1);
    });
    expect(page.server.uploads[0]).toMatchObject({
      type: 'finish',
      startNumber: 12,
      appliedOffsetMs: 20,
      deviceTapMs: START_OF_DAY,
      uncorrected: false,
      source: 'online',
      stationId: 'station-1',
      stationName: 'Ziel',
    });
    // Once uploaded, the record comes from the server and is listed once.
    const list = region('Zeiten');
    await waitFor(() => {
      expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    });
    expect(within(list).queryByText('Wartet auf Upload')).toBeNull();
  });

  it('types into the input and records with Enter in the input', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    await user.type(input(), '7{Enter}');
    await waitFor(() => {
      expect(page.server.uploads).toHaveLength(1);
    });
    expect(page.server.uploads[0]).toMatchObject({ startNumber: 7, type: 'finish' });
    expect((input() as HTMLInputElement).value).toBe('');
  });

  it('records an unassigned time with Enter or the recording key when the input is empty', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    await user.keyboard('{Enter}');
    await user.keyboard('{F5}');
    await waitFor(() => {
      expect(page.server.uploads).toHaveLength(2);
    });
    for (const upload of page.server.uploads) {
      expect(upload.startNumber).toBeUndefined();
      expect(upload.transponderCode).toBeUndefined();
    }
    const list = region('Zeiten');
    await waitFor(() => {
      expect(within(list).getAllByText('Nicht zugeordnet')).toHaveLength(2);
    });
  });

  it('keeps the focus where it was when the recording key is pressed (Req 17.4)', async () => {
    const user = userEvent.setup();
    await openReady();
    const outdoor = screen.getByRole('checkbox', { name: 'Outdoor-Modus' });
    outdoor.focus();
    await user.keyboard('12');
    expect(document.activeElement).toBe(outdoor);
    await user.keyboard('{F5}');
    expect(document.activeElement).toBe(outdoor);
    expect((input() as HTMLInputElement).value).toBe('');
    await within(region('Zuletzt erfasst')).findByText('Startnummer 12, Anna Muster');
  });

  it('keeps the browser from reloading the page on F5', async () => {
    await openReady();
    expect(fireEvent.keyDown(document.body, { key: 'F5' })).toBe(false);
  });

  it('records the type chosen with the switch', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    await user.click(screen.getByRole('radio', { name: 'Start' }));
    await user.keyboard('7{Enter}');
    await waitFor(() => {
      expect(page.server.uploads).toHaveLength(1);
    });
    expect(page.server.uploads[0]).toMatchObject({ type: 'start', startNumber: 7 });
  });

  it('can switch the type by keyboard', async () => {
    const user = userEvent.setup();
    await openReady();
    const finish = screen.getByRole('radio', { name: 'Ziel' }) as HTMLInputElement;
    const start = screen.getByRole('radio', { name: 'Start' }) as HTMLInputElement;
    expect(finish.checked).toBe(true);
    start.focus();
    await user.keyboard(' ');
    expect(start.checked).toBe(true);
    expect(finish.checked).toBe(false);
  });

  it('restores the record type of the device', async () => {
    const settings = new MemorySettings();
    settings.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ recordType: 'start' }));
    await openReady({ settings });
    expect((screen.getByRole('radio', { name: 'Start' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('radio', { name: 'Ziel' }) as HTMLInputElement).checked).toBe(false);
  });

  it('keeps the start number after a record when the device asks for it', async () => {
    const settings = new MemorySettings();
    settings.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ keepStartNumber: true }));
    const page = await openReady({ settings });
    await fireEvent.change(input(), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start erfassen' }));
    await waitFor(() => {
      expect(page.server.uploads).toHaveLength(1);
    });
    expect((input() as HTMLInputElement).value).toBe('7');
  });

  it('uses a configured recording key instead of F5 (Req 17.7)', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    expect(screen.getByText('Aufnahmetaste: F5')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Aufnahmetaste ändern' }));
    expect(screen.getByText('Drücken Sie jetzt die gewünschte Taste. Esc bricht ab.')).toBeTruthy();
    await user.keyboard('a');
    expect(screen.getByText(/Diese Taste kann nicht verwendet werden/)).toBeTruthy();
    await user.keyboard('{F9}');
    expect(await screen.findByText('Aufnahmetaste: F9')).toBeTruthy();
    expect(JSON.parse(page.settings.data.get(SETTINGS_STORAGE_KEY) ?? '{}')).toMatchObject({
      recordingKey: 'F9',
    });
    // Choosing the key did not record anything.
    expect(page.server.uploads).toHaveLength(0);

    expect(fireEvent.keyDown(document.body, { key: 'F5' })).toBe(true);
    await user.keyboard('{F9}');
    await waitFor(() => {
      expect(page.server.uploads).toHaveLength(1);
    });
  });

  it('restores the recording key of the device', async () => {
    const settings = new MemorySettings();
    settings.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ recordingKey: 'F8' }));
    const user = userEvent.setup();
    const page = await openReady({ settings });
    expect(screen.getByText('Aufnahmetaste: F8')).toBeTruthy();
    await user.keyboard('{F8}');
    await waitFor(() => {
      expect(page.server.uploads).toHaveLength(1);
    });
  });
});

describe('recording by button (Req 6.2, 6.3)', () => {
  it('records a finish with the finish button and shows the time at once', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    const finish = screen.getByRole('button', { name: 'Ziel erfassen' });
    const started = performance.now();
    await user.click(finish);
    const last = region('Zuletzt erfasst');
    await within(last).findByText(clockText(TAP), {}, { timeout: 200 });
    expect(performance.now() - started).toBeLessThan(200);
    await waitFor(() => {
      expect(page.server.uploads).toHaveLength(1);
    });
    // One tap is one record, although pointer and click both fire.
    expect(page.server.uploads[0]).toMatchObject({ type: 'finish' });
    expect(page.server.uploads[0]?.startNumber).toBeUndefined();
  });

  it('records a start with the start button, linked to the typed start number', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    await user.keyboard('7');
    await user.click(screen.getByRole('button', { name: 'Start erfassen' }));
    await waitFor(() => {
      expect(page.server.uploads).toHaveLength(1);
    });
    expect(page.server.uploads[0]).toMatchObject({ type: 'start', startNumber: 7 });
    expect((input() as HTMLInputElement).value).toBe('');
  });

  it('records once for a click without pointer press (keyboard, assistive technology)', async () => {
    const page = await openReady();
    fireEvent.click(screen.getByRole('button', { name: 'Ziel erfassen' }));
    await waitFor(() => {
      expect(page.server.uploads).toHaveLength(1);
    });
  });

  it('records with the keyboard on a focused button', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    screen.getByRole('button', { name: 'Start erfassen' }).focus();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(page.server.uploads).toHaveLength(1);
    });
    expect(page.server.uploads[0]).toMatchObject({ type: 'start' });
  });

  it('gives both buttons at least 44 px (Req 6.2)', async () => {
    // jsdom has no layout; the class that holds the size is checked in timekeeping-layout.test.ts.
    await openReady();
    for (const name of ['Start erfassen', 'Ziel erfassen']) {
      expect(screen.getByRole('button', { name }).className).toContain('timekeeping-action');
    }
  });
});

describe('checks while typing (Req 16)', () => {
  it('shows the name within 200 ms of each keystroke', async () => {
    const user = userEvent.setup();
    await openReady();
    await user.keyboard('1');
    const before = performance.now();
    await user.keyboard('2');
    expect(screen.getByText('Anna Muster (Startnummer 12)')).toBeTruthy();
    expect(performance.now() - before).toBeLessThan(200);
  });

  it('warns about a start number that no registration has, and plays the warning sound (Req 16.2, 16.3)', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    await user.click(screen.getByRole('checkbox', { name: 'Warnton bei unbekannter Startnummer' }));
    page.sound.play.mockClear();

    await user.keyboard('99');
    expect(screen.getByText('Startnummer 99 ist keiner Anmeldung zugeordnet.')).toBeTruthy();
    expect(page.sound.play).toHaveBeenCalledTimes(1);
    expect(page.sound.play).toHaveBeenCalledWith('warning');

    await user.keyboard('{Backspace}{Backspace}12');
    expect(screen.queryByText(/ist keiner Anmeldung zugeordnet/)).toBeNull();
  });

  it('does not play the warning sound while it is off', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    await user.keyboard('99');
    expect(page.sound.play).not.toHaveBeenCalled();
  });

  it('records an unknown number anyway, unassigned, and says so (Req 17.13)', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    await user.keyboard('99{Enter}');
    const last = await screen.findByRole('region', { name: 'Zuletzt erfasst' });
    await within(last).findByText(
      /Startnummer 99 ist keiner Anmeldung zugeordnet\. Die Zeit bleibt/,
    );
    expect(within(last).getByText('Nicht zugeordnet')).toBeTruthy();
    await waitFor(() => {
      expect(page.server.uploads).toHaveLength(1);
    });
    // The number is sent, so the server can link it when the start list here was stale.
    expect(page.server.uploads[0]).toMatchObject({ startNumber: 99 });
  });

  it('says that "0" is not a start number', async () => {
    const user = userEvent.setup();
    await openReady();
    await user.keyboard('0');
    expect(screen.getByText('„0“ ist keine gültige Startnummer.')).toBeTruthy();
  });

  it('shows how many times are stored and warns at the maximum (Req 16.4, 16.5)', async () => {
    const user = userEvent.setup();
    const page = await openReady({
      records: [serverRecord({ id: 's1', registrationId: 'r1', startNumber: 12 })],
    });
    await user.keyboard('12');
    expect(await screen.findByText('Bisher 1 Zielzeit gespeichert.')).toBeTruthy();
    expect(
      screen.getByText(/Höchstzahl erreicht: Pro Startnummer sind höchstens 1 vorgesehen/),
    ).toBeTruthy();

    // The time is still recorded, and the warning stays visible with it.
    await user.keyboard('{Enter}');
    const last = await screen.findByRole('region', { name: 'Zuletzt erfasst' });
    await within(last).findByText(/hatte schon 1 gespeicherte Zeiten \(Höchstzahl 1\)/);
    await waitFor(() => {
      expect(page.server.uploads).toHaveLength(1);
    });
  });

  it('counts per record type and uses the maximum of the event', async () => {
    const user = userEvent.setup();
    await openReady({
      event: makeEvent({ maxRecordsPerNumber: 2 }),
      records: [
        serverRecord({ id: 's1', registrationId: 'r1', startNumber: 12 }),
        serverRecord({
          id: 's2',
          recordIdentifier: 'remote-2',
          type: 'start',
          registrationId: 'r1',
          startNumber: 12,
        }),
      ],
    });
    await user.keyboard('12');
    expect(await screen.findByText('Bisher 1 Zielzeit gespeichert.')).toBeTruthy();
    expect(screen.queryByText(/Höchstzahl erreicht/)).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Start' }));
    expect(screen.getByText('Bisher 1 Startzeit gespeichert.')).toBeTruthy();
  });
});

describe('transponder mode (Req 17.11)', () => {
  it('records the character sequence with Enter as transponder code', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    await user.click(screen.getByRole('checkbox', { name: 'Transponder-Modus' }));
    const field = screen.getByRole('textbox', { name: /^Transponder-Code/ });
    await user.type(field, 'T-100');
    expect(screen.getByText('Anna Muster (Startnummer 12) gehört zum Code T-100.')).toBeTruthy();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(page.server.uploads).toHaveLength(1);
    });
    expect(page.server.uploads[0]).toMatchObject({
      transponderCode: 'T-100',
      source: 'transponder',
    });
    const list = region('Zeiten');
    await within(list).findByText('Startnummer 12, Anna Muster');
    expect(within(list).getByText('Transponder')).toBeTruthy();
  });

  it('warns about a code without a registration', async () => {
    const user = userEvent.setup();
    await openReady();
    await user.click(screen.getByRole('checkbox', { name: 'Transponder-Modus' }));
    await user.type(screen.getByRole('textbox', { name: /^Transponder-Code/ }), 'X-9');
    expect(
      screen.getByText('Der Transponder-Code X-9 ist keiner Anmeldung zugeordnet.'),
    ).toBeTruthy();
  });

  it('is only offered for events with transponder codes', async () => {
    await openReady({ startList: [BEN] });
    expect(screen.queryByRole('checkbox', { name: 'Transponder-Modus' })).toBeNull();
  });
});

describe('acoustic signal (Req 17.15)', () => {
  it('plays a confirmation sound for every recorded time once it is switched on, and keeps the choice', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    await user.keyboard('{F5}');
    await waitFor(() => {
      expect(page.server.uploads).toHaveLength(1);
    });
    expect(page.sound.play).not.toHaveBeenCalled();

    await user.click(screen.getByRole('checkbox', { name: 'Signalton bei jeder erfassten Zeit' }));
    page.sound.play.mockClear();
    await user.keyboard('{F5}');
    await waitFor(() => {
      expect(page.sound.play).toHaveBeenCalledWith('confirm');
    });
    expect(JSON.parse(page.settings.data.get(SETTINGS_STORAGE_KEY) ?? '{}')).toMatchObject({
      beepOnRecord: true,
    });
  });

  it('restores the sound options of the device', async () => {
    const settings = new MemorySettings();
    settings.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ beepOnRecord: true, warningSound: true }),
    );
    await openReady({ settings });
    const beep = screen.getByRole('checkbox', { name: 'Signalton bei jeder erfassten Zeit' });
    expect((beep as HTMLInputElement).checked).toBe(true);
    expect(
      (
        screen.getByRole('checkbox', {
          name: 'Warnton bei unbekannter Startnummer',
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
  });

  it('plays each sound from its test button without switching it on', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    await user.click(
      screen.getByRole('button', { name: 'Signalton bei jeder erfassten Zeit testen' }),
    );
    expect(page.sound.play).toHaveBeenLastCalledWith('confirm');
    await user.click(
      screen.getByRole('button', { name: 'Warnton bei unbekannter Startnummer testen' }),
    );
    expect(page.sound.play).toHaveBeenLastCalledWith('warning');
    expect(
      (
        screen.getByRole('checkbox', {
          name: 'Signalton bei jeder erfassten Zeit',
        }) as HTMLInputElement
      ).checked,
    ).toBe(false);
  });
});

describe('haptic feedback (roadmap 2.7)', () => {
  const installVibrate = () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
    return vibrate;
  };
  afterEach(() => {
    delete (navigator as { vibrate?: unknown }).vibrate;
  });

  it('offers vibration only when the device supports it', async () => {
    await openReady();
    expect(
      (
        screen.getByRole('checkbox', {
          name: 'Vibration bei jeder erfassten Zeit',
        }) as HTMLInputElement
      ).disabled,
    ).toBe(true);
    expect(screen.getByText('Dieses Gerät kann nicht vibrieren.')).toBeTruthy();
  });

  it('vibrates for a recorded time and keeps the choice on the device', async () => {
    const vibrate = installVibrate();
    const user = userEvent.setup();
    const page = await openReady();
    await user.click(screen.getByRole('checkbox', { name: 'Vibration bei jeder erfassten Zeit' }));
    expect(vibrate).toHaveBeenCalledWith(50);
    vibrate.mockClear();
    await user.keyboard('{F5}');
    await waitFor(() => {
      expect(vibrate).toHaveBeenCalledWith(50);
    });
    expect(JSON.parse(page.settings.data.get(SETTINGS_STORAGE_KEY) ?? '{}')).toMatchObject({
      hapticOnRecord: true,
    });
  });
});

describe('undo the last record (roadmap 2.8)', () => {
  it('discards a record that still waits for upload', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    page.server.uploadFailure = { status: 500, error: 'internal_error' };
    await user.keyboard('{F5}');
    await within(region('Zeiten')).findByText('Wartet auf Upload');
    await user.click(screen.getByRole('button', { name: 'Letzte Zeit rückgängig machen' }));
    await waitFor(() => {
      expect(within(region('Zeiten')).queryByText('Wartet auf Upload')).toBeNull();
    });
    expect(screen.getByText('Noch keine Zeit auf diesem Gerät erfasst.')).toBeTruthy();
    expect(screen.getByText('Alle Zeiten sind hochgeladen.')).toBeTruthy();
  });

  it('deletes an uploaded record on the server, where the deletion is audited', async () => {
    const user = userEvent.setup();
    const page = await openReady({
      handlers: {
        'DELETE /api/events/e1/time-records/*': {
          body: {
            record: serverRecord({ id: 'srv-1', recordIdentifier: 'gone', deleted: true }),
          },
        },
      },
    });
    await user.keyboard('{F5}');
    await waitFor(() => {
      expect(page.server.uploads).toHaveLength(1);
    });
    await screen.findByText('Alle Zeiten sind hochgeladen.');
    await user.click(screen.getByRole('button', { name: 'Letzte Zeit rückgängig machen' }));
    await waitFor(() => {
      expect(page.calls.some((call) => call.method === 'DELETE')).toBe(true);
    });
    expect(page.calls.find((call) => call.method === 'DELETE')?.path).toBe(
      '/api/events/e1/time-records/srv-1',
    );
    expect(screen.getByText('Noch keine Zeit auf diesem Gerät erfasst.')).toBeTruthy();
  });
});

describe('outdoor mode (Req 20.1, 20.5, 20.6)', () => {
  it('switches the display and stores the choice on the device', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    expect(document.documentElement.getAttribute('data-outdoor')).toBeNull();
    const toggle = screen.getByRole('checkbox', { name: 'Outdoor-Modus' }) as HTMLInputElement;
    await user.click(toggle);
    expect(toggle.checked).toBe(true);
    expect(document.documentElement.getAttribute('data-outdoor')).toBe('true');
    expect(JSON.parse(page.settings.data.get(SETTINGS_STORAGE_KEY) ?? '{}')).toMatchObject({
      outdoor: true,
    });
    await user.click(toggle);
    expect(document.documentElement.getAttribute('data-outdoor')).toBeNull();
    expect(JSON.parse(page.settings.data.get(SETTINGS_STORAGE_KEY) ?? '{}')).toMatchObject({
      outdoor: false,
    });
  });

  it('restores the setting of the device when the view opens, before the event is loaded', async () => {
    const settings = new MemorySettings();
    settings.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ outdoor: true }));
    const page = await renderPage({ settings });
    expect(document.documentElement.getAttribute('data-outdoor')).toBe('true');
    const toggle = await screen.findByRole('checkbox', { name: 'Outdoor-Modus' });
    expect((toggle as HTMLInputElement).checked).toBe(true);
    page.unmount();
    // Leaving the view ends outdoor mode of the document; the device keeps the setting.
    expect(document.documentElement.getAttribute('data-outdoor')).toBeNull();
    expect(JSON.parse(settings.data.get(SETTINGS_STORAGE_KEY) ?? '{}')).toMatchObject({
      outdoor: true,
    });
  });

  it('ignores a damaged stored setting', async () => {
    const settings = new MemorySettings();
    settings.setItem(SETTINGS_STORAGE_KEY, '{not json');
    await openReady({ settings });
    expect(document.documentElement.getAttribute('data-outdoor')).toBeNull();
  });
});

describe('countdown mode (Req 6.7)', () => {
  const schedule = () => [
    { ...ANNA, startTime: START_OF_DAY + 65_000 },
    { ...BEN, startTime: START_OF_DAY + 125_000 },
  ];

  it('shows the time remaining until the next scheduled start', async () => {
    const user = userEvent.setup();
    const page = await openReady({ startList: schedule() });
    expect(screen.queryByText('Nächster Start in')).toBeNull();
    await user.click(
      screen.getByRole('checkbox', { name: 'Countdown bis zum nächsten Start anzeigen' }),
    );
    const countdown = screen.getByText('Nächster Start in').parentElement as HTMLElement;
    // 65 s minus the 20 ms offset, rounded up to whole seconds.
    expect(within(countdown).getByText('01:05')).toBeTruthy();
    expect(
      within(countdown).getByText(
        `Startnummer 12, Anna Muster, um ${clockText(START_OF_DAY + 65_000, 0)}`,
      ),
    ).toBeTruthy();

    await act(async () => {
      await page.env.advance(5_000);
    });
    expect(within(countdown).getByText('01:00')).toBeTruthy();

    // After the first start the countdown goes on to the next one.
    await act(async () => {
      await page.env.advance(61_000);
    });
    expect(within(countdown).getByText('00:59')).toBeTruthy();
    expect(within(countdown).getByText(/Startnummer 7, Ben Beispiel/)).toBeTruthy();
  });

  it('says so when no start is left, and skips participants marked DNS', async () => {
    const user = userEvent.setup();
    await openReady({
      startList: [{ ...ANNA, startTime: START_OF_DAY + 10_000, participationStatus: 'DNS' }],
    });
    await user.click(
      screen.getByRole('checkbox', { name: 'Countdown bis zum nächsten Start anzeigen' }),
    );
    expect(screen.getByText('Kein weiterer Start geplant.')).toBeTruthy();
  });

  it('keeps the setting on the device', async () => {
    const user = userEvent.setup();
    const page = await openReady({ startList: schedule() });
    await user.click(
      screen.getByRole('checkbox', { name: 'Countdown bis zum nächsten Start anzeigen' }),
    );
    expect(JSON.parse(page.settings.data.get(SETTINGS_STORAGE_KEY) ?? '{}')).toMatchObject({
      countdown: true,
    });
  });

  it('shows the corrected time of day', async () => {
    await openReady();
    expect(screen.getByRole('timer', { name: 'Uhrzeit (mit Abgleich)' }).textContent).toBe(
      clockText(START_OF_DAY + 20, 1),
    );
  });
});

describe('synchronization and offline indicators (Req 6.4, 18.7 to 18.9)', () => {
  it('shows the measured offset and uncertainty and no warning while it is within the threshold', async () => {
    await openReady();
    const status = region('Verbindung und Uhr');
    expect(within(status).getByText('Uhrabweichung +20 ms (±0 ms)')).toBeTruthy();
    expect(within(status).getByText('Online')).toBeTruthy();
    expect(within(status).getByText('Alle Zeiten sind hochgeladen.')).toBeTruthy();
    expect(within(status).queryByText(/überschreitet/)).toBeNull();
    expect(within(status).queryByText(/nicht mit dem Server abgeglichen/)).toBeNull();
  });

  it('warns when the offset exceeds the threshold of the event (Req 18.7, 18.10)', async () => {
    await openReady({ serverOffsetMs: 250 });
    expect(
      await screen.findByText(
        'Die Abweichung der Geräteuhr von 250 ms überschreitet die Schwelle von 100 ms.',
      ),
    ).toBeTruthy();
    // The warning does not stop recording.
    expect(
      (screen.getByRole('button', { name: 'Ziel erfassen' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('uses the sync threshold of the event', async () => {
    await openReady({ serverOffsetMs: 250, event: makeEvent({ syncThresholdMs: 300 }) });
    expect(screen.queryByText(/überschreitet/)).toBeNull();
  });

  it('warns when no measurement has succeeded and marks the records as uncorrected (Req 18.9)', async () => {
    const user = userEvent.setup();
    const page = await openReady({ serverOffsetMs: undefined });
    expect(
      await screen.findByText(/Die Geräteuhr ist nicht mit dem Server abgeglichen/),
    ).toBeTruthy();
    expect(screen.getByText('Uhr nicht abgeglichen')).toBeTruthy();

    await user.keyboard('{F5}');
    const list = region('Zeiten');
    await within(list).findByText('Unkorrigiert');
    await waitFor(() => {
      expect(page.server.uploads).toHaveLength(1);
    });
    expect(page.server.uploads[0]).toMatchObject({ uncorrected: true, appliedOffsetMs: 0 });
  });

  it('shows the offline indicator and the queued count, and uploads after reconnecting (Req 6.4, 6.5)', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    page.server.networkDown = true;
    await act(async () => {
      page.env.setOnline(false);
      await Promise.resolve();
    });
    const status = region('Verbindung und Uhr');
    expect(await within(status).findByText('Offline')).toBeTruthy();
    expect(within(status).getByText(/Keine Verbindung zum Server/)).toBeTruthy();

    await user.keyboard('12{Enter}');
    await user.keyboard('7{Enter}');
    expect(await within(status).findByText('2 Zeiten warten auf den Upload')).toBeTruthy();
    expect(page.server.uploads).toHaveLength(0);
    const list = region('Zeiten');
    expect(await within(list).findAllByText('Wartet auf Upload')).toHaveLength(2);
    expect(within(list).getAllByText('Ziel')).toHaveLength(2);

    page.server.networkDown = false;
    await act(async () => {
      page.env.setOnline(true);
      await Promise.resolve();
    });
    expect(await within(status).findByText('Alle Zeiten sind hochgeladen.')).toBeTruthy();
    expect(within(status).getByText('Online')).toBeTruthy();
    // Uploaded in the order of recording, with the offline source.
    expect(page.server.uploads.map((u) => u.startNumber)).toEqual([12, 7]);
    expect(page.server.uploads.map((u) => u.source)).toEqual(['offline', 'offline']);
    await waitFor(() => {
      expect(within(list).queryByText('Wartet auf Upload')).toBeNull();
    });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  });

  it('shows the last upload error and the retry time (Req 6.5)', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    page.server.uploadFailure = { status: 500, error: 'internal_error' };
    await user.keyboard('{F5}');
    const status = region('Verbindung und Uhr');
    expect(await within(status).findByText('Upload-Fehler')).toBeTruthy();
    expect(
      within(status).getByText(
        'Der Server meldet einen Fehler (Status 500). Die Zeiten bleiben auf dem Gerät.',
      ),
    ).toBeTruthy();
    expect(within(status).getByText('1 Zeit wartet auf den Upload')).toBeTruthy();
    expect(within(status).getByText(/Nächster Versuch um /)).toBeTruthy();
  });

  it('stops on a missing grant, keeps the data and resumes on request', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    page.server.uploadFailure = { status: 403, error: 'forbidden' };
    await user.keyboard('{F5}');
    const status = region('Verbindung und Uhr');
    expect(
      await within(status).findByText(/darf für diese Veranstaltung keine Zeiten senden/),
    ).toBeTruthy();
    page.server.uploadFailure = undefined;
    await user.click(within(status).getByRole('button', { name: 'Upload fortsetzen' }));
    expect(await within(status).findByText('Alle Zeiten sind hochgeladen.')).toBeTruthy();
    expect(page.server.uploads).toHaveLength(1);
  });
});

describe('live record list (Req 5.9)', () => {
  it('opens the stream of the event and lists the records of the server, newest first', async () => {
    await openReady({
      records: [
        serverRecord({ id: 's1', recordIdentifier: 'a', effectiveTimeMs: START_OF_DAY - 90_000 }),
        serverRecord({
          id: 's2',
          recordIdentifier: 'b',
          effectiveTimeMs: START_OF_DAY - 30_000,
          registrationId: 'r1',
          startNumber: 12,
        }),
      ],
    });
    expect(FakeEventSource.last?.url).toBe('/api/events/e1/stream');
    const items = within(region('Zeiten')).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(
      within(items[0] as HTMLElement).getByText(clockText(START_OF_DAY - 30_000)),
    ).toBeTruthy();
    expect(within(items[0] as HTMLElement).getByText('Startnummer 12, Anna Muster')).toBeTruthy();
    expect(
      within(items[1] as HTMLElement).getByText(clockText(START_OF_DAY - 90_000)),
    ).toBeTruthy();
    expect(within(items[1] as HTMLElement).getByText('Nicht zugeordnet')).toBeTruthy();
  });

  it('shows records of other stations as they arrive and announces them', async () => {
    await openReady();
    const stream = FakeEventSource.last;
    expect(within(region('Zeiten')).getByText('Noch keine Zeiten.')).toBeTruthy();

    await stream?.emit(
      'record.created',
      serverRecord({
        id: 's9',
        recordIdentifier: 'other-1',
        registrationId: 'r2',
        startNumber: 7,
        effectiveTimeMs: START_OF_DAY - 1000,
      }),
    );
    const list = region('Zeiten');
    expect(within(list).getByText('Startnummer 7, Ben Beispiel')).toBeTruthy();
    const announcement = `Neue Zeit: Ziel, Startnummer 7, Ben Beispiel, ${clockText(START_OF_DAY - 1000)}`;
    expect(screen.getByText(announcement).getAttribute('role')).toBe('status');
  });

  it('shows a correction by an organizer, and removes a deleted record', async () => {
    await openReady({
      records: [
        serverRecord({ id: 's1', recordIdentifier: 'a', effectiveTimeMs: START_OF_DAY - 5000 }),
      ],
    });
    const stream = FakeEventSource.last;
    const list = region('Zeiten');
    expect(within(list).getByText(clockText(START_OF_DAY - 5000))).toBeTruthy();

    await stream?.emit(
      'record.updated',
      serverRecord({
        id: 's1',
        recordIdentifier: 'a',
        effectiveTimeMs: START_OF_DAY - 4000,
        flaggedForReview: true,
      }),
    );
    expect(within(list).queryByText(clockText(START_OF_DAY - 5000))).toBeNull();
    expect(within(list).getByText(clockText(START_OF_DAY - 4000))).toBeTruthy();
    expect(within(list).getByText('Zur Prüfung markiert')).toBeTruthy();

    await stream?.emit(
      'record.deleted',
      serverRecord({ id: 's1', recordIdentifier: 'a', deleted: true }),
    );
    expect(within(list).getByText('Noch keine Zeiten.')).toBeTruthy();
  });

  it('orders by effective time after a correction', async () => {
    await openReady({
      records: [
        serverRecord({ id: 's1', recordIdentifier: 'a', effectiveTimeMs: START_OF_DAY - 5000 }),
        serverRecord({ id: 's2', recordIdentifier: 'b', effectiveTimeMs: START_OF_DAY - 9000 }),
      ],
    });
    await FakeEventSource.last?.emit(
      'record.updated',
      serverRecord({ id: 's2', recordIdentifier: 'b', effectiveTimeMs: START_OF_DAY - 1000 }),
    );
    const items = within(region('Zeiten')).getAllByRole('listitem');
    expect(within(items[0] as HTMLElement).getByText(clockText(START_OF_DAY - 1000))).toBeTruthy();
  });

  it('loads the list again when the stream reconnects and says when it is broken', async () => {
    const page = await openReady();
    const stream = FakeEventSource.last;
    const listCalls = () =>
      page.calls.filter((c) => c.method === 'GET' && c.path === '/api/events/e1/time-records')
        .length;
    const before = listCalls();

    await stream?.emit('error');
    expect(await screen.findByText(/Die Live-Verbindung ist unterbrochen/)).toBeTruthy();

    page.server.records.push(serverRecord({ id: 's5', recordIdentifier: 'missed' }));
    await stream?.emit('open');
    await waitFor(() => {
      expect(listCalls()).toBeGreaterThan(before);
    });
    expect(screen.queryByText(/Die Live-Verbindung ist unterbrochen/)).toBeNull();
    expect(await within(region('Zeiten')).findAllByRole('listitem')).toHaveLength(1);
  });

  it('closes the stream when the page goes away', async () => {
    const page = await openReady();
    const stream = FakeEventSource.last;
    page.unmount();
    expect(stream?.closed).toBe(true);
  });

  it('shows a failed list with a retry', async () => {
    const user = userEvent.setup();
    let answers = 0;
    await renderPage({
      handlers: {
        'GET /api/events/e1/time-records': () =>
          answers++ === 0
            ? { status: 500, body: { error: 'internal_error', message: 'boom' } }
            : { body: { records: [] } },
      },
    });
    expect(
      await screen.findByText('Die Liste der Zeiten konnte nicht geladen werden.'),
    ).toBeTruthy();
    await user.click(within(region('Zeiten')).getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByText('Noch keine Zeiten.')).toBeTruthy();
  });

  it('shows only the newest records of a long list', async () => {
    const records = Array.from({ length: 60 }, (_, i) =>
      serverRecord({
        id: `s${i}`,
        recordIdentifier: `r${i}`,
        effectiveTimeMs: START_OF_DAY - i * 1000,
      }),
    );
    await openReady({ records });
    const list = region('Zeiten');
    expect(within(list).getAllByRole('listitem')).toHaveLength(50);
    expect(within(list).getByText('Die neuesten 50 von 60 Zeiten, neueste zuerst.')).toBeTruthy();
  });
});

describe('assigning unassigned records (Req 5.3, 17.8)', () => {
  const unassigned = () => [
    serverRecord({ id: 's1', recordIdentifier: 'u1', effectiveTimeMs: START_OF_DAY - 5000 }),
  ];
  const assignButtonName = `Zeit von ${clockText(START_OF_DAY - 5000)} zuordnen`;

  it('assigns by start number with the keyboard and shows the registration', async () => {
    const user = userEvent.setup();
    const calls: unknown[] = [];
    await openReady({
      records: unassigned(),
      handlers: {
        'POST /api/events/e1/time-records/s1/assign': (request) => {
          calls.push(request.body);
          return {
            body: {
              record: serverRecord({
                id: 's1',
                recordIdentifier: 'u1',
                effectiveTimeMs: START_OF_DAY - 5000,
                registrationId: 'r1',
                startNumber: 12,
              }),
            },
          };
        },
      },
    });
    const button = within(region('Zeiten')).getByRole('button', { name: assignButtonName });
    button.focus();
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog', { name: 'Zeit zuordnen' });
    // The recording keys do not record while the dialog has the keyboard.
    await user.keyboard('12');
    expect(
      (within(dialog).getByRole('textbox', { name: /Startnummer/ }) as HTMLInputElement).value,
    ).toBe('12');
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(calls).toEqual([{ startNumber: 12 }]);
    const list = region('Zeiten');
    expect(within(list).getByText('Startnummer 12, Anna Muster')).toBeTruthy();
    expect(within(list).queryByRole('button', { name: assignButtonName })).toBeNull();
    expect(screen.getByText(/Zeit zugeordnet: Startnummer 12, Anna Muster/)).toBeTruthy();
  });

  it('rejects an invalid number and reports a number without registration', async () => {
    const user = userEvent.setup();
    await openReady({
      records: unassigned(),
      handlers: {
        'POST /api/events/e1/time-records/s1/assign': {
          status: 404,
          body: { error: 'not_found', message: 'Registration not found.' },
        },
      },
    });
    await user.click(within(region('Zeiten')).getByRole('button', { name: assignButtonName }));
    const dialog = await screen.findByRole('dialog', { name: 'Zeit zuordnen' });
    await user.click(within(dialog).getByRole('button', { name: 'Zuordnen' }));
    expect(
      await within(dialog).findByText('Bitte geben Sie eine gültige Startnummer ein.'),
    ).toBeTruthy();
    await user.type(within(dialog).getByRole('textbox', { name: /Startnummer/ }), '99');
    await user.click(within(dialog).getByRole('button', { name: 'Zuordnen' }));
    expect(
      await within(dialog).findByText('Diese Startnummer ist keiner Anmeldung zugeordnet.'),
    ).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers no assignment for records that have a registration or only exist on this device', async () => {
    const user = userEvent.setup();
    const page = await openReady({
      records: [serverRecord({ id: 's1', registrationId: 'r1', startNumber: 12 })],
    });
    page.server.uploadFailure = { status: 500, error: 'internal_error' };
    await user.keyboard('{F5}');
    await within(region('Zeiten')).findByText('Wartet auf Upload');
    expect(within(region('Zeiten')).queryByRole('button', { name: /zuordnen/ })).toBeNull();
  });
});

describe('start suggestion for unassigned start records (roadmap 2.1)', () => {
  const scheduled = [
    { ...ANNA, startTime: START_OF_DAY + 60_000 },
    { ...BEN, startTime: START_OF_DAY + 120_000 },
  ];
  const unassignedStart = (time: number) =>
    serverRecord({ id: 's1', recordIdentifier: 'u1', type: 'start', effectiveTimeMs: time });

  it('suggests the nearest scheduled participant and assigns with one tap', async () => {
    const user = userEvent.setup();
    const calls: unknown[] = [];
    await openReady({
      startList: scheduled,
      records: [unassignedStart(START_OF_DAY + 70_000)],
      handlers: {
        'POST /api/events/e1/time-records/s1/assign': (request) => {
          calls.push(request.body);
          return {
            body: {
              record: serverRecord({
                id: 's1',
                recordIdentifier: 'u1',
                type: 'start',
                effectiveTimeMs: START_OF_DAY + 70_000,
                registrationId: 'r1',
                startNumber: 12,
              }),
            },
          };
        },
      },
    });
    const list = region('Zeiten');
    expect(
      within(list).getByText(
        `Vorschlag: Startnummer 12, Anna Muster (geplanter Start ${clockText(START_OF_DAY + 60_000, 0)}).`,
      ),
    ).toBeTruthy();
    await user.click(
      within(list).getByRole('button', {
        name: `Vorschlag für die Zeit von ${clockText(START_OF_DAY + 70_000)} übernehmen`,
      }),
    );
    await waitFor(() => {
      expect(calls).toEqual([{ startNumber: 12 }]);
    });
    expect(within(list).getByText('Startnummer 12, Anna Muster')).toBeTruthy();
    expect(screen.getByText(/Zeit zugeordnet: Startnummer 12, Anna Muster/)).toBeTruthy();
  });

  it('has no suggestion for finish records or records far from the schedule', async () => {
    await openReady({
      startList: scheduled,
      records: [
        serverRecord({
          id: 's1',
          recordIdentifier: 'u1',
          type: 'finish',
          effectiveTimeMs: START_OF_DAY + 60_000,
        }),
        serverRecord({
          id: 's2',
          recordIdentifier: 'u2',
          type: 'start',
          effectiveTimeMs: START_OF_DAY + 20 * 60_000,
        }),
      ],
    });
    expect(within(region('Zeiten')).queryByText(/Vorschlag/)).toBeNull();
  });

  it('leaves out participants who already started', async () => {
    await openReady({
      startList: scheduled,
      records: [
        serverRecord({
          id: 's0',
          recordIdentifier: 'started',
          type: 'start',
          effectiveTimeMs: START_OF_DAY + 59_000,
          registrationId: 'r1',
          startNumber: 12,
        }),
        unassignedStart(START_OF_DAY + 61_000),
      ],
    });
    expect(
      within(region('Zeiten')).getByText(/Vorschlag: Startnummer 7, Ben Beispiel/),
    ).toBeTruthy();
  });

  it('falls back to the assign dialog with the number and the reason when one tap fails', async () => {
    const user = userEvent.setup();
    await openReady({
      startList: scheduled,
      records: [unassignedStart(START_OF_DAY + 70_000)],
      handlers: {
        'POST /api/events/e1/time-records/s1/assign': {
          status: 500,
          body: { error: 'internal_error', message: 'boom' },
        },
      },
    });
    await user.click(
      within(region('Zeiten')).getByRole('button', { name: /Vorschlag für die Zeit/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Zeit zuordnen' });
    expect(
      (within(dialog).getByRole('textbox', { name: /Startnummer/ }) as HTMLInputElement).value,
    ).toBe('12');
    expect(
      within(dialog).getByText('Es ist ein Fehler aufgetreten. Bitte versuchen Sie es erneut.'),
    ).toBeTruthy();
  });
});

describe('start list', () => {
  it('can be refreshed by hand', async () => {
    const user = userEvent.setup();
    const page = await openReady();
    page.server.startList = [ANNA, BEN, { ...BEN, registrationId: 'r3', startNumber: 40 }];
    await user.click(screen.getByRole('button', { name: 'Startliste aktualisieren' }));
    expect(await screen.findByText('Startliste aktualisiert: 3 Startnummern.')).toBeTruthy();
    await user.keyboard('40');
    expect(screen.getByText('Ben Beispiel (Startnummer 40)')).toBeTruthy();
  });

  it('reports a refresh that failed', async () => {
    const user = userEvent.setup();
    let answers = 0;
    await openReady({
      handlers: {
        'GET /api/events/e1/start-list': () =>
          answers++ === 0
            ? { body: { startList: [ANNA] } }
            : { status: 500, body: { error: 'internal_error', message: 'boom' } },
      },
    });
    await user.click(screen.getByRole('button', { name: 'Startliste aktualisieren' }));
    expect(
      await screen.findByText('Die Startliste konnte nicht aktualisiert werden.'),
    ).toBeTruthy();
  });
});

describe('accessibility (Req 13.4, 17.8)', () => {
  it('has no violations in the ready state with records, warnings and the countdown', async () => {
    const user = userEvent.setup();
    const settings = new MemorySettings();
    settings.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ countdown: true }));
    const page = await openReady({
      settings,
      startList: [{ ...ANNA, startTime: START_OF_DAY + 60_000 }, BEN],
      serverOffsetMs: 500,
      records: [
        serverRecord({ id: 's1', recordIdentifier: 'a', effectiveTimeMs: START_OF_DAY - 5000 }),
        serverRecord({
          id: 's2',
          recordIdentifier: 'b',
          effectiveTimeMs: START_OF_DAY - 6000,
          registrationId: 'r1',
          startNumber: 12,
          flaggedForReview: true,
        }),
      ],
    });
    await screen.findByText(/überschreitet/);
    await user.keyboard('99');
    await user.keyboard('{Enter}');
    await screen.findByText(/Die Zeit bleibt unzugeordnet/);
    await user.keyboard('12');
    await screen.findByText('Anna Muster (Startnummer 12)');
    await expectNoA11yViolations(page.container);
  });

  it('has no violations in the station prompt, the error state and the offline state', async () => {
    const prompt = await renderPage({ station: false });
    await screen.findByLabelText(/Stationsname/);
    await expectNoA11yViolations(prompt.container);
    prompt.unmount();

    const failed = await renderPage({
      handlers: {
        'GET /api/events/e1': { status: 500, body: { error: 'internal_error', message: 'x' } },
      },
    });
    await screen.findByText('Die Zeitnahme konnte nicht geladen werden.');
    await expectNoA11yViolations(failed.container);
    failed.unmount();

    const page = await openReady();
    await act(async () => {
      page.env.setOnline(false);
      await Promise.resolve();
    });
    await screen.findByText('Offline');
    await expectNoA11yViolations(page.container);
  });

  it('has no violations with the assign dialog open', async () => {
    const user = userEvent.setup();
    await openReady({
      records: [
        serverRecord({ id: 's1', recordIdentifier: 'u1', effectiveTimeMs: START_OF_DAY - 5000 }),
      ],
    });
    await user.click(within(region('Zeiten')).getByRole('button', { name: /zuordnen/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Zeit zuordnen' });
    await expectNoA11yViolations(dialog);
  });

  it('reaches every action with the keyboard in a sensible order', async () => {
    const user = userEvent.setup();
    await openReady({
      records: [
        serverRecord({ id: 's1', recordIdentifier: 'u1', effectiveTimeMs: START_OF_DAY - 5000 }),
      ],
    });
    const seen: string[] = [];
    for (let i = 0; i < 30; i += 1) {
      await user.tab();
      const active = document.activeElement as HTMLElement;
      seen.push(
        active.getAttribute('aria-label') ??
          (active as HTMLInputElement).labels?.[0]?.textContent ??
          active.textContent ??
          '',
      );
    }
    const mustReach = [
      'Outdoor-Modus',
      'Station umbenennen',
      'Start',
      'Ziel',
      'Start erfassen',
      'Ziel erfassen',
      assignButtonLabel(),
      'Signalton bei jeder erfassten Zeit',
      'Aufnahmetaste ändern',
      'Startliste aktualisieren',
    ];
    for (const label of mustReach) {
      expect(
        seen.some((text) => text.startsWith(label)),
        label,
      ).toBe(true);
    }
  });
});

function assignButtonLabel(): string {
  return `Zeit von ${clockText(START_OF_DAY - 5000)} zuordnen`;
}
