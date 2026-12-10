import { describe, expect, it } from 'vitest';
import type { PublicEvent, RegistrationInput } from '../../api';
import {
  cacheEvent,
  cachedEvent,
  dequeue,
  enqueue,
  loadQueue,
  QUEUE_STORAGE_KEY,
  type RegistrationStorage,
} from './offline';

function memoryStorage(initial: Record<string, string> = {}): RegistrationStorage & {
  data: Map<string, string>;
} {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

const brokenStorage: RegistrationStorage = {
  getItem: () => {
    throw new Error('access denied');
  },
  setItem: () => {
    throw new Error('access denied');
  },
  removeItem: () => {
    throw new Error('access denied');
  },
};

const event = { id: 'e1', name: 'E2E Time Trial' } as PublicEvent;
const input: RegistrationInput = {
  firstName: 'Ada',
  lastName: 'Example',
  birthDate: '1990-04-12',
  gender: 'female',
  contact: 'ada@example.org',
  consent: true,
};

describe('offline registration desk (roadmap 6.4)', () => {
  it('caches the event page and reads it back by id', () => {
    const storage = memoryStorage();
    expect(cachedEvent('e1', storage)).toBeUndefined();
    cacheEvent(event, storage);
    expect(cachedEvent('e1', storage)).toMatchObject({ id: 'e1', name: 'E2E Time Trial' });
    expect(cachedEvent('e2', storage)).toBeUndefined();
  });

  it('treats malformed or foreign cache entries as missing', () => {
    const storage = memoryStorage({
      'open-timing.registration.event.e1': '{not json',
      'open-timing.registration.event.e2': JSON.stringify({ id: 'e2' }),
    });
    expect(cachedEvent('e1', storage)).toBeUndefined();
    expect(cachedEvent('e2', storage)).toBeUndefined();
  });

  it('queues registrations and removes them once delivered', () => {
    const storage = memoryStorage();
    expect(loadQueue(storage)).toEqual([]);
    expect(enqueue({ eventId: 'e1', input, firstName: 'Ada' }, storage, 1000, () => 0.5)).toBe(
      true,
    );
    expect(enqueue({ eventId: 'e1', input, firstName: 'Bob' }, storage, 2000, () => 0.25)).toBe(
      true,
    );
    const queue = loadQueue(storage);
    expect(queue.map((entry) => entry.firstName)).toEqual(['Ada', 'Bob']);
    expect(queue[0]).toMatchObject({ eventId: 'e1', queuedAt: 1000, input });
    expect(new Set(queue.map((entry) => entry.id)).size).toBe(2);

    dequeue([queue[0]?.id ?? ''], storage);
    expect(loadQueue(storage).map((entry) => entry.firstName)).toEqual(['Bob']);
    dequeue(['unknown'], storage);
    expect(loadQueue(storage)).toHaveLength(1);
  });

  it('ignores queue entries that are not registrations', () => {
    const storage = memoryStorage({
      [QUEUE_STORAGE_KEY]: JSON.stringify([{ id: 'x' }, 'nonsense', null]),
    });
    expect(loadQueue(storage)).toEqual([]);
  });

  it('survives a storage that is unavailable or broken', () => {
    // The real unavailable case is `localStorage` access throwing (private mode); a storage
    // that throws on every operation stands for it.
    expect(cachedEvent('e1', brokenStorage)).toBeUndefined();
    expect(loadQueue(brokenStorage)).toEqual([]);
    expect(enqueue({ eventId: 'e1', input, firstName: 'Ada' }, brokenStorage)).toBe(false);
    expect(() => dequeue(['x'], brokenStorage)).not.toThrow();
    expect(() => cacheEvent(event, brokenStorage)).not.toThrow();
  });
});
