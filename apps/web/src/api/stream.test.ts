import { describe, expect, it, vi } from 'vitest';
import { ApiClient } from './client';
import { timeRecordsApi } from './time-records';

class FakeEventSource {
  static last: FakeEventSource | undefined;
  readonly listeners = new Map<string, ((event: Event) => void)[]>();
  closed = false;
  constructor(readonly url: string) {
    FakeEventSource.last = this;
  }
  addEventListener(type: string, listener: (event: Event) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  close() {
    this.closed = true;
  }
  emit(type: string, data?: string) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(data === undefined ? new Event(type) : new MessageEvent(type, { data }));
    }
  }
}

describe('time record stream (Req 5.9)', () => {
  const api = timeRecordsApi(new ApiClient());
  const open = (handlers: Parameters<typeof api.openStream>[1]) =>
    api.openStream('e 1', handlers, (url) => new FakeEventSource(url) as unknown as EventSource);

  it('connects to the stream of the event and delivers typed events', () => {
    const created = vi.fn();
    const results = vi.fn();
    open({ 'record.created': created, 'results.updated': results });
    const source = FakeEventSource.last as FakeEventSource;
    expect(source.url).toBe('/api/events/e%201/stream');

    source.emit('record.created', JSON.stringify({ id: 'r1', type: 'finish', startNumber: 7 }));
    source.emit('results.updated', JSON.stringify({ eventId: 'e 1' }));
    expect(created).toHaveBeenCalledWith({ id: 'r1', type: 'finish', startNumber: 7 });
    expect(results).toHaveBeenCalledWith({ eventId: 'e 1' });
  });

  it('skips a malformed message and keeps listening', () => {
    const created = vi.fn();
    open({ 'record.created': created });
    const source = FakeEventSource.last as FakeEventSource;
    source.emit('record.created', '{not json');
    source.emit('record.created', '{"id":"r2"}');
    expect(created).toHaveBeenCalledTimes(1);
    expect(created).toHaveBeenCalledWith({ id: 'r2' });
  });

  it('reports connection changes and closes', () => {
    const onOpen = vi.fn();
    const onError = vi.fn();
    const stream = open({ onOpen, onError });
    const source = FakeEventSource.last as FakeEventSource;
    source.emit('open');
    source.emit('error');
    expect(onOpen).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledOnce();
    stream.close();
    expect(source.closed).toBe(true);
  });
});
