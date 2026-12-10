import { useCallback, useEffect, useRef, useState } from 'react';
import { isApiError, useApi } from '../../api';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { dequeue, loadQueue, type QueuedRegistration } from './offline';

export interface RegistrationQueue {
  /** Whether the browser sees a network connection. */
  online: boolean;
  /** Registrations still waiting on this device. */
  queued: number;
  /** Delivered by the last attempt. */
  sent: number;
  /** Could not be delivered by the last attempt (server refused, still stored). */
  failed: number;
  sending: boolean;
  /** Re-reads the queue after another part of the page saved an entry. */
  refresh(): void;
  /** Tries to deliver everything now. Runs by itself when the connection returns. */
  flush(): Promise<void>;
}

/**
 * The queue of registrations taken without a connection (roadmap 6.4). Every saved entry is
 * sent as soon as the browser reports a connection again; a duplicate answer counts as
 * delivered, because it means an earlier attempt reached the server but its answer was lost.
 */
export function useRegistrationQueue(): RegistrationQueue {
  const api = useApi();
  const online = useOnlineStatus();
  const [queue, setQueue] = useState<QueuedRegistration[]>(() => loadQueue());
  const [outcome, setOutcome] = useState({ sent: 0, failed: 0 });
  const [sending, setSending] = useState(false);
  const running = useRef(false);

  const refresh = useCallback((): void => {
    setQueue(loadQueue());
    setOutcome({ sent: 0, failed: 0 });
  }, []);

  const flush = useCallback(async (): Promise<void> => {
    if (running.current) return;
    const entries = loadQueue();
    if (entries.length === 0) {
      setQueue([]);
      return;
    }
    running.current = true;
    setSending(true);
    const delivered: string[] = [];
    let failed = 0;
    for (const entry of entries) {
      try {
        await api.public.register(entry.eventId, entry.input);
        delivered.push(entry.id);
      } catch (error) {
        if (isApiError(error) && error.code === 'duplicate_registration') delivered.push(entry.id);
        else failed += 1;
      }
    }
    if (delivered.length > 0) dequeue(delivered);
    running.current = false;
    setSending(false);
    setQueue(loadQueue());
    setOutcome({ sent: delivered.length, failed });
  }, [api]);

  useEffect(() => {
    if (online) void flush();
  }, [online, flush]);

  return {
    online,
    queued: queue.length,
    sent: outcome.sent,
    failed: outcome.failed,
    sending,
    refresh,
    flush,
  };
}
