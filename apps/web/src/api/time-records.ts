import type { ApiClient } from './client';
import type {
  ClockOffsetSample,
  ParticipationStatus,
  StreamEventMap,
  StreamEventName,
  TimeRecordCorrection,
  TimeRecordQuery,
  TimeRecordUpload,
  TimeRecordUploadResult,
  TimeRecordView,
} from './types';

const enc = encodeURIComponent;

export type StreamHandlers = {
  [K in StreamEventName]?: (data: StreamEventMap[K]) => void;
} & {
  /** The connection is (re)established. Messages are not replayed: reload the record list. */
  onOpen?: () => void;
  /** The connection broke. `EventSource` reconnects by itself. */
  onError?: () => void;
};

export interface EventStream {
  close(): void;
}

/** Subset of `EventSource` that the stream needs; tests pass a fake. */
export type EventSourceFactory = (url: string) => EventSource;

const STREAM_EVENTS: readonly StreamEventName[] = [
  'record.created',
  'record.updated',
  'record.deleted',
  'results.updated',
];

/** Timekeeping: records, clock offset, live stream and participation status (Req 5, 16-18). */
export function timeRecordsApi(client: ApiClient) {
  const base = (eventId: string) => `/api/events/${enc(eventId)}`;
  const record = (eventId: string, recordId: string) =>
    `${base(eventId)}/time-records/${enc(recordId)}`;
  const one = async (promise: Promise<{ record: TimeRecordView }>) => (await promise).record;

  return {
    /**
     * Uploads records in recording order. Idempotent by `recordIdentifier`: a record that is
     * already stored still counts as success (Req 18.12). At most 1000 records per call.
     */
    upload: (eventId: string, records: readonly TimeRecordUpload[], signal?: AbortSignal) =>
      client.json<TimeRecordUploadResult>('POST', `${base(eventId)}/time-records`, {
        body: { records },
        ...(signal ? { signal } : {}),
      }),
    /** Ordered by effective time. */
    list: async (eventId: string, query: TimeRecordQuery = {}, signal?: AbortSignal) =>
      (
        await client.json<{ records: TimeRecordView[] }>('GET', `${base(eventId)}/time-records`, {
          query: { ...query },
          ...(signal ? { signal } : {}),
        })
      ).records,
    /** Corrects a record or sets its review flag; the server keeps an audit entry (Req 5.5). */
    correct: (eventId: string, recordId: string, input: TimeRecordCorrection) =>
      one(
        client.json<{ record: TimeRecordView }>('PATCH', record(eventId, recordId), {
          body: input,
        }),
      ),
    /** Links a record to a registration by start number or registration id. */
    assign: (
      eventId: string,
      recordId: string,
      target: { startNumber: number } | { registrationId: string },
    ) =>
      one(
        client.json<{ record: TimeRecordView }>('POST', `${record(eventId, recordId)}/assign`, {
          body: target,
        }),
      ),
    delete: (eventId: string, recordId: string) =>
      one(client.json<{ record: TimeRecordView }>('DELETE', record(eventId, recordId))),
    /** Marks DNS, DNF or DSQ, or back to `ok` (Req 5.8). */
    setParticipationStatus: (
      eventId: string,
      registrationId: string,
      participationStatus: ParticipationStatus,
    ) =>
      client.json<{ registrationId: string; participationStatus: ParticipationStatus }>(
        'PUT',
        `${base(eventId)}/registrations/${enc(registrationId)}/participation-status`,
        { body: { participationStatus } },
      ),

    /**
     * One round trip of the clock-offset measurement. The caller records its own clock before
     * and after the call and combines the four timestamps (`domain`: clock-sync.ts).
     */
    clockOffset: (eventId: string, signal?: AbortSignal) =>
      client.json<ClockOffsetSample>('POST', `${base(eventId)}/clock-offset`, {
        ...(signal ? { signal } : {}),
      }),

    /**
     * Opens the Server-Sent Events stream of an event (Req 5.9). The session cookie authorizes
     * it. Call `close()` when the view unmounts.
     */
    openStream: (
      eventId: string,
      handlers: StreamHandlers,
      createEventSource: EventSourceFactory = (url) => new EventSource(url),
    ): EventStream => {
      const source = createEventSource(client.url(`${base(eventId)}/stream`));
      for (const name of STREAM_EVENTS) {
        const handler = handlers[name] as ((data: unknown) => void) | undefined;
        if (handler === undefined) continue;
        source.addEventListener(name, (event) => {
          try {
            handler(JSON.parse((event as MessageEvent<string>).data) as unknown);
          } catch {
            // A malformed message is skipped; the next one is independent.
          }
        });
      }
      if (handlers.onOpen) source.addEventListener('open', handlers.onOpen);
      if (handlers.onError) source.addEventListener('error', handlers.onError);
      return {
        close: () => {
          source.close();
        },
      };
    },
  };
}
