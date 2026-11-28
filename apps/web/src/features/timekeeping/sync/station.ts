/**
 * The station of this device in an event (Req 18.2, 18.3). The first time a timekeeper opens the
 * timekeeping view of an event on a device, the view asks for a station name; the generated
 * station identifier and the name stay on the device and are sent with every record.
 */
import { newUuid } from './ids';
import type { SyncStorage } from './storage';
import type { StationInfo } from './types';

/** The API accepts station names of 1 to 100 characters. */
export const STATION_NAME_MAX_LENGTH = 100;

export type StationNameProblem = 'empty' | 'too-long';

export class InvalidStationNameError extends Error {
  override readonly name = 'InvalidStationNameError';
  constructor(readonly problem: StationNameProblem) {
    super(
      problem === 'empty'
        ? 'The station name is empty.'
        : `The station name has more than ${STATION_NAME_MAX_LENGTH} characters.`,
    );
  }
}

/** Trims the name and checks its length. For the live validation of the prompt. */
export function validateStationName(
  input: string,
): { ok: true; name: string } | { ok: false; problem: StationNameProblem } {
  const name = input.trim();
  if (name === '') return { ok: false, problem: 'empty' };
  if (name.length > STATION_NAME_MAX_LENGTH) return { ok: false, problem: 'too-long' };
  return { ok: true, name };
}

/** The station stored for the event on this device, or undefined on first use. */
export function loadStation(
  storage: SyncStorage,
  eventId: string,
): Promise<StationInfo | undefined> {
  return storage.getStation(eventId);
}

/** True when the timekeeper must be asked for a station name (first use on this device). */
export async function needsStationName(storage: SyncStorage, eventId: string): Promise<boolean> {
  return (await storage.getStation(eventId)) === undefined;
}

/**
 * Stores the station name. The first call creates the station identifier; later calls rename
 * the station and keep the identifier, so records of the same device stay in one station.
 * @throws InvalidStationNameError for an empty or too long name
 */
export async function saveStationName(
  storage: SyncStorage,
  eventId: string,
  name: string,
  newId: () => string = newUuid,
): Promise<StationInfo> {
  const checked = validateStationName(name);
  if (!checked.ok) throw new InvalidStationNameError(checked.problem);
  const existing = await storage.getStation(eventId);
  const station: StationInfo = {
    stationId: existing?.stationId ?? newId(),
    stationName: checked.name,
  };
  await storage.putStation(eventId, station);
  return station;
}
