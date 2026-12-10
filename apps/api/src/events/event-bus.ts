/**
 * In-process publish/subscribe per event, feeding the SSE streams (Req 5.9).
 * A single API process serves one database, so no external broker is needed.
 */

export interface StreamMessage {
  /** SSE event name, e.g. `record.created`. */
  event: string;
  data: unknown;
}

export interface StreamSubscriber {
  send(message: StreamMessage): void;
  /** Called when the bus shuts down; the subscriber should end its stream. */
  close(): void;
}

export class EventBus {
  private readonly subscribers = new Map<string, Set<StreamSubscriber>>();

  /** Registers a subscriber for an event. Returns the function that removes it. */
  subscribe(eventId: string, subscriber: StreamSubscriber): () => void {
    let set = this.subscribers.get(eventId);
    if (set === undefined) {
      set = new Set();
      this.subscribers.set(eventId, set);
    }
    set.add(subscriber);
    return () => {
      const current = this.subscribers.get(eventId);
      if (current === undefined) return;
      current.delete(subscriber);
      if (current.size === 0) this.subscribers.delete(eventId);
    };
  }

  /** Delivers a message to every subscriber of the event. A failing subscriber cannot affect others. */
  publish(eventId: string, message: StreamMessage): void {
    const set = this.subscribers.get(eventId);
    if (set === undefined) return;
    for (const subscriber of [...set]) {
      try {
        subscriber.send(message);
      } catch {
        // The subscriber cleans itself up when its connection closes.
      }
    }
  }

  subscriberCount(eventId?: string): number {
    if (eventId !== undefined) return this.subscribers.get(eventId)?.size ?? 0;
    let n = 0;
    for (const set of this.subscribers.values()) n += set.size;
    return n;
  }

  /** Open subscribers per event id, for diagnostics. */
  subscriberCounts(): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const [eventId, set] of this.subscribers) {
      if (set.size > 0) counts[eventId] = set.size;
    }
    return counts;
  }

  /** Ends all streams, e.g. on server shutdown. */
  closeAll(): void {
    const all = [...this.subscribers.values()].flatMap((s) => [...s]);
    this.subscribers.clear();
    for (const subscriber of all) {
      try {
        subscriber.close();
      } catch {
        // Already closed.
      }
    }
  }
}
