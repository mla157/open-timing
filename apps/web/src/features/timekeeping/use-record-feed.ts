/**
 * The live record list of the timekeeping view (Req 5.9, 6.4):
 *
 * - the records of the server: one list call, then the SSE stream of the event keeps them
 *   current (created, corrected and deleted records of all stations),
 * - the records of this device that the server has not acknowledged yet (the offline queue).
 *
 * The stream does not replay messages, so the list is loaded again whenever the stream
 * (re)connects and after the queue got an acknowledgement from the server.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApi, type TimeRecordView } from '../../api';
import type { QueuedRecord } from './sync';

export type FeedStatus = 'loading' | 'ready' | 'error';

/** lost: the stream broke or cannot be opened; EventSource reconnects by itself. */
export type StreamState = 'connecting' | 'open' | 'lost';

export interface UseRecordFeedOptions {
  eventId: string;
  /** Records on this device without acknowledgement, oldest first (`useSync().listPending`). */
  listPending: () => Promise<QueuedRecord[]>;
  /**
   * Changes whenever the server acknowledged records (`queue.lastUploadAtMs`). The acknowledged
   * records then come from the server list instead of the queue.
   */
  uploadStamp: number | null;
  /** A record of another station arrived through the stream. */
  onRemoteRecord?: ((record: TimeRecordView) => void) | undefined;
}

export interface RecordFeed {
  status: FeedStatus;
  error: unknown;
  /** Records of the server, in no particular order; `mergeRecords` orders them. */
  server: readonly TimeRecordView[];
  pending: readonly QueuedRecord[];
  stream: StreamState;

  reload(): Promise<void>;
  /** Shows a record that was just stored on the device, then re-reads the queue. */
  addLocal(record: QueuedRecord): void;
  /** Drops a pending record that was discarded on the device (undo) from the shown list. */
  removeLocal(recordIdentifier: string): void;
  /** Puts a changed record of the server (for example after assigning it) into the list. */
  replace(record: TimeRecordView): void;
}

export function useRecordFeed(options: UseRecordFeedOptions): RecordFeed {
  const { eventId, listPending, uploadStamp } = options;
  const api = useApi();
  const [status, setStatus] = useState<FeedStatus>('loading');
  const [error, setError] = useState<unknown>(undefined);
  const [byId, setById] = useState<ReadonlyMap<string, TimeRecordView>>(new Map());
  const [pending, setPending] = useState<readonly QueuedRecord[]>([]);
  const [stream, setStream] = useState<StreamState>('connecting');

  const remoteRef = useRef(options.onRemoteRecord);
  useEffect(() => {
    remoteRef.current = options.onRemoteRecord;
  });
  const knownRef = useRef<ReadonlyMap<string, TimeRecordView>>(byId);
  useEffect(() => {
    knownRef.current = byId;
  }, [byId]);

  // A newer request replaces an older one that is still running, so a slow answer never
  // overwrites a fresh one.
  const listRequest = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++listRequest.current;
    try {
      const records = await api.timeRecords.list(eventId);
      if (mine !== listRequest.current) return;
      setById(new Map(records.map((record) => [record.id, record])));
      setStatus('ready');
      setError(undefined);
    } catch (failure) {
      if (mine !== listRequest.current) return;
      // A failed refresh keeps the records that are shown.
      setStatus((current) => (current === 'ready' ? 'ready' : 'error'));
      setError(failure);
    }
  }, [api, eventId]);

  const pendingRequest = useRef(0);
  const refreshPending = useCallback(async () => {
    const mine = ++pendingRequest.current;
    try {
      const records = await listPending();
      if (mine === pendingRequest.current) setPending(records);
    } catch {
      // The queue could not be read; what is shown stays.
    }
  }, [listPending]);

  useEffect(() => {
    setStatus('loading');
    setById(new Map());
    void reload();
    return () => {
      listRequest.current += 1;
    };
  }, [reload]);

  useEffect(() => {
    void refreshPending();
  }, [refreshPending]);

  // The server acknowledged records: take them from the server list, then drop them from the
  // queue view, so that a record never disappears between the two.
  const seenStamp = useRef(uploadStamp);
  useEffect(() => {
    if (uploadStamp === seenStamp.current) return;
    seenStamp.current = uploadStamp;
    if (uploadStamp !== null) void reload().then(refreshPending);
  }, [uploadStamp, reload, refreshPending]);

  useEffect(() => {
    if (typeof EventSource === 'undefined') {
      setStream('lost');
      return undefined;
    }
    setStream('connecting');
    const apply = (record: TimeRecordView) => {
      setById((current) => new Map(current).set(record.id, record));
    };
    const opened = api.timeRecords.openStream(eventId, {
      'record.created': (record) => {
        if (!knownRef.current.has(record.id)) remoteRef.current?.(record);
        apply(record);
      },
      'record.updated': apply,
      'record.deleted': (record) => {
        setById((current) => {
          const next = new Map(current);
          next.delete(record.id);
          return next;
        });
      },
      onOpen: () => {
        setStream('open');
        void reload();
      },
      onError: () => {
        setStream('lost');
      },
    });
    return () => {
      opened.close();
    };
  }, [api, eventId, reload]);

  const addLocal = useCallback(
    (record: QueuedRecord) => {
      setPending((current) =>
        current.some((item) => item.recordIdentifier === record.recordIdentifier)
          ? current
          : [...current, record],
      );
      void refreshPending();
    },
    [refreshPending],
  );

  const server = useMemo(() => [...byId.values()], [byId]);

  const replace = useCallback((record: TimeRecordView) => {
    setById((current) => new Map(current).set(record.id, record));
  }, []);

  const removeLocal = useCallback((recordIdentifier: string) => {
    setPending((current) =>
      current.filter((record) => record.recordIdentifier !== recordIdentifier),
    );
  }, []);

  return { status, error, server, pending, stream, reload, addLocal, removeLocal, replace };
}
