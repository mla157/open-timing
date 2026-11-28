import { describe, expect, it } from 'vitest';
import {
  InvalidStationNameError,
  loadStation,
  needsStationName,
  saveStationName,
  STATION_NAME_MAX_LENGTH,
  validateStationName,
} from './station';
import { MemorySyncStorage } from './storage';

describe('station of this device (Req 18.3)', () => {
  it('asks for a name on the first use of an event, then not again', async () => {
    const storage = new MemorySyncStorage();
    expect(await needsStationName(storage, 'e1')).toBe(true);
    expect(await loadStation(storage, 'e1')).toBeUndefined();

    const station = await saveStationName(storage, 'e1', 'Finish', () => 'station-1');
    expect(station).toEqual({ stationId: 'station-1', stationName: 'Finish' });
    expect(await needsStationName(storage, 'e1')).toBe(false);
    expect(await loadStation(storage, 'e1')).toEqual(station);
  });

  it('keeps a station per event', async () => {
    const storage = new MemorySyncStorage();
    let n = 0;
    const newId = () => `id-${(n += 1)}`;
    await saveStationName(storage, 'e1', 'Start', newId);
    expect(await needsStationName(storage, 'e2')).toBe(true);
    await saveStationName(storage, 'e2', 'Finish', newId);
    expect((await loadStation(storage, 'e1'))?.stationName).toBe('Start');
    expect((await loadStation(storage, 'e2'))?.stationName).toBe('Finish');
    expect((await loadStation(storage, 'e1'))?.stationId).not.toBe(
      (await loadStation(storage, 'e2'))?.stationId,
    );
  });

  it('renaming keeps the station identifier', async () => {
    const storage = new MemorySyncStorage();
    const first = await saveStationName(storage, 'e1', 'Start', () => 'id-1');
    const renamed = await saveStationName(storage, 'e1', '  Start 2 ', () => 'id-2');
    expect(renamed).toEqual({ stationId: first.stationId, stationName: 'Start 2' });
  });

  it('generates a UUID by default', async () => {
    const station = await saveStationName(new MemorySyncStorage(), 'e1', 'A');
    expect(station.stationId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('rejects an empty or too long name and stores nothing', async () => {
    const storage = new MemorySyncStorage();
    await expect(saveStationName(storage, 'e1', '   ')).rejects.toMatchObject({
      name: 'InvalidStationNameError',
      problem: 'empty',
    });
    await expect(
      saveStationName(storage, 'e1', 'x'.repeat(STATION_NAME_MAX_LENGTH + 1)),
    ).rejects.toBeInstanceOf(InvalidStationNameError);
    expect(await needsStationName(storage, 'e1')).toBe(true);
  });

  it('validateStationName trims and checks the length of the API (1 to 100)', () => {
    expect(validateStationName(' A ')).toEqual({ ok: true, name: 'A' });
    expect(validateStationName('')).toEqual({ ok: false, problem: 'empty' });
    expect(validateStationName('x'.repeat(100)).ok).toBe(true);
    expect(validateStationName('x'.repeat(101))).toEqual({ ok: false, problem: 'too-long' });
  });
});
