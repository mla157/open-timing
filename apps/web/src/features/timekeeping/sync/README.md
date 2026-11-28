# Offline queue and clock sync (timekeeping)

Everything the timekeeping page needs to record times safely: a persistent queue that uploads in
recording order, the clock offset measurement, and the station of the device. Only `useSync.ts`
uses React; the other modules take their environment (clock, timers, storage, API) as arguments.

```tsx
const sync = useSync({ eventId, syncThresholdMs: event.syncThresholdMs });

if (sync.needsStationName) /* ask for a name, then */ await sync.setStationName(name);
const stored = await sync.record({ type: 'finish', startNumber: 12 }); // on the device when it resolves
```

- `sync.status`: `loading`, `needs-station` (first use, Req 18.3) or `ready`. `record` works when `ready`.
- `sync.queue`: `pending`, `online`, `uploading`, `blocked`, `error`, `nextRetryAtMs`, `lastUploadAtMs`.
  `error.kind` is `network`, `server` and `storage` (retried by itself), or `unauthorized`, `forbidden`
  and `rejected` (uploads stopped, data kept; `sync.resume()` continues after the cause is fixed).
- `sync.clock`: `measurement` (`offsetMs`, `uncertaintyMs`, or null), `lastSuccessAtMs`, `warnings`
  (`not-synchronized`, `offset-exceeds-threshold`, `uncertainty-exceeds-threshold`), `failure`.
- `record()` returns the `QueuedRecord`; its time is `computeEffectiveTimeMs(deviceTapMs, appliedOffsetMs)`
  from `@open-timing/domain`. `listPending()` lists records the server has not acknowledged yet.

Rules of the queue:

- Order is the storage sequence number, never the device time. A batch is always the oldest records.
- A record leaves the queue only after the server answered `stored`, `duplicate` or `discarded` for it.
  Uploading again is safe (idempotent by `recordIdentifier`).
- No successful clock measurement: offset 0 and `uncorrected: true` (Req 18.14).
- `source` is `offline` while offline, else `transponder` for a transponder code, else `online`.

Tests use `test-support.ts` (`createTestEnvironment`, `FakeServer`) and `MemorySyncStorage`, or
`fake-indexeddb` for `IndexedDbSyncStorage`.
