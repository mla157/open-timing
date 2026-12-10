/**
 * The offline registration desk (roadmap 6.4): at a venue without connectivity the event page
 * and the registrations taken there stay on the device until the server is reachable again.
 *
 * The event data is cached on every successful load, so the page can be opened offline after it
 * was opened once. Registrations made offline are queued and sent later; the server still
 * checks them (duplicates are reported, and a duplicate on retry means the registration
 * arrived after all).
 */
import type { PublicEvent, RegistrationInput } from '../../api';

export const EVENT_CACHE_PREFIX = 'open-timing.registration.event.';
export const QUEUE_STORAGE_KEY = 'open-timing.registration.queue';

/** The part of `Storage` the desk needs. */
export type RegistrationStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface QueuedRegistration {
  /** Local identifier, only used to remove the entry again. */
  id: string;
  eventId: string;
  input: RegistrationInput;
  /** The participant's first name, repeated on the confirmation. */
  firstName: string;
  /** When the desk saved it (epoch ms). */
  queuedAt: number;
}

function defaultStorage(): RegistrationStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    // Access is denied in some privacy modes.
    return undefined;
  }
}

/** Keeps the public event page for offline use. */
export function cacheEvent(
  event: PublicEvent,
  storage: RegistrationStorage | undefined = defaultStorage(),
): void {
  try {
    storage?.setItem(EVENT_CACHE_PREFIX + event.id, JSON.stringify(event));
  } catch {
    // The cache is only a convenience; the page works without it while online.
  }
}

/** The last cached copy of the event page, if there is one. */
export function cachedEvent(
  eventId: string,
  storage: RegistrationStorage | undefined = defaultStorage(),
): PublicEvent | undefined {
  try {
    const raw = storage?.getItem(EVENT_CACHE_PREFIX + eventId);
    if (raw == null) return undefined;
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return undefined;
    const event = value as Partial<PublicEvent>;
    return event.id === eventId && typeof event.name === 'string'
      ? (value as PublicEvent)
      : undefined;
  } catch {
    // Malformed or foreign data counts as no cache.
    return undefined;
  }
}

function isQueuedRegistration(value: unknown): value is QueuedRegistration {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  const input = entry['input'];
  return (
    typeof entry['id'] === 'string' &&
    typeof entry['eventId'] === 'string' &&
    typeof entry['firstName'] === 'string' &&
    typeof entry['queuedAt'] === 'number' &&
    typeof input === 'object' &&
    input !== null &&
    typeof (input as Record<string, unknown>)['firstName'] === 'string'
  );
}

export function loadQueue(
  storage: RegistrationStorage | undefined = defaultStorage(),
): QueuedRegistration[] {
  try {
    const raw = storage?.getItem(QUEUE_STORAGE_KEY);
    if (raw == null) return [];
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter(isQueuedRegistration) : [];
  } catch {
    return [];
  }
}

function saveQueue(queue: readonly QueuedRegistration[], storage: RegistrationStorage): boolean {
  try {
    storage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(queue));
    return true;
  } catch {
    return false;
  }
}

/** Saves a registration on the device. Returns false when the storage refused it. */
export function enqueue(
  entry: Omit<QueuedRegistration, 'id' | 'queuedAt'>,
  storage: RegistrationStorage | undefined = defaultStorage(),
  now: number = Date.now(),
  random: () => number = Math.random,
): boolean {
  if (storage === undefined) return false;
  const queue = loadQueue(storage);
  const id = `${now.toString(36)}-${Math.floor(random() * 1e9).toString(36)}`;
  return saveQueue([...queue, { ...entry, id, queuedAt: now }], storage);
}

/** Removes delivered registrations from the queue. */
export function dequeue(
  ids: readonly string[],
  storage: RegistrationStorage | undefined = defaultStorage(),
): void {
  if (storage === undefined || ids.length === 0) return;
  const delivered = new Set(ids);
  saveQueue(
    loadQueue(storage).filter((entry) => !delivered.has(entry.id)),
    storage,
  );
}
