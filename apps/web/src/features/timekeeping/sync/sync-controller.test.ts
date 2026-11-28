import { describe, expect, it } from 'vitest';
import { MemorySyncStorage } from './storage';
import { createSyncController } from './sync-controller';
import { createTestEnvironment, FakeServer, settle } from './test-support';

function setup(options: { serverOffsetMs?: number; latencyMs?: number } = {}) {
  const env = createTestEnvironment();
  const server = new FakeServer({ env, ...options });
  const storage = new MemorySyncStorage();
  const controller = createSyncController({
    eventId: 'e1',
    station: { stationId: 'st-1', stationName: 'Finish' },
    storage,
    api: server,
    env,
  });
  return { env, server, storage, controller };
}

describe('sync controller', () => {
  it('uploads records with the station and the offset of the latest measurement (Req 18.5, 18.6)', async () => {
    const { controller, server } = setup({ serverOffsetMs: 120, latencyMs: 8 });
    await controller.start();
    await settle(); // the first measurement
    expect(controller.clock.current()).toEqual({ offsetMs: 120, uncertaintyMs: 8 });

    await controller.queue.record({ type: 'start', startNumber: 5 });
    await controller.queue.idle();
    expect([...server.stored.values()]).toMatchObject([
      {
        type: 'start',
        startNumber: 5,
        appliedOffsetMs: 120,
        offsetUncertaintyMs: 8,
        uncorrected: false,
        stationId: 'st-1',
        stationName: 'Finish',
      },
    ]);
    controller.stop();
  });

  it('marks records uncorrected until a measurement succeeds, then corrects them (Req 18.14)', async () => {
    const { controller, server, env } = setup({ serverOffsetMs: -30 });
    server.clockScript.push('network');
    await controller.start();
    await settle();
    expect(controller.clock.current()).toBeNull();

    const before = await controller.queue.record({ type: 'finish' });
    expect(before).toMatchObject({ appliedOffsetMs: 0, uncorrected: true });

    await env.advance(2000); // the retry of the measurement succeeds
    expect(controller.clock.current()).toMatchObject({ offsetMs: -30 });
    const after = await controller.queue.record({ type: 'finish' });
    expect(after).toMatchObject({ appliedOffsetMs: -30, uncorrected: false });
    await controller.queue.idle();
    expect(server.storedOrder).toEqual([before.recordIdentifier, after.recordIdentifier]);
    controller.stop();
  });

  it('shows offline when the clock sync cannot reach the server although nothing is uploaded (Req 6.4)', async () => {
    const { controller, server, env } = setup();
    server.clockScript.push('ok', 'network');
    await controller.start();
    await settle();
    expect(controller.queue.getState().online).toBe(true);

    await env.advance(30_000); // the measurement fails
    expect(controller.queue.getState().online).toBe(false);
    await env.advance(2000); // the retry works
    expect(controller.queue.getState().online).toBe(true);
    controller.stop();
  });

  it('an HTTP error answer of the clock endpoint does not mean offline', async () => {
    const { controller, server } = setup();
    server.clockScript.push({ status: 503 });
    await controller.start();
    await settle();
    expect(controller.queue.getState().online).toBe(true);
    controller.stop();
  });

  it('continues a stopped upload when a clock measurement succeeds again (login restored)', async () => {
    const { controller, server, env } = setup();
    await controller.start();
    await settle();
    server.script.push({ status: 401, code: 'unauthorized' });
    await controller.queue.record({ type: 'finish' });
    await controller.queue.idle();
    expect(controller.queue.getState()).toMatchObject({ blocked: true, pending: 1 });

    await env.advance(30_000); // the regular measurement works: the session is valid again
    await controller.queue.idle();
    expect(controller.queue.getState()).toMatchObject({ blocked: false, error: null, pending: 0 });
    expect(server.storedOrder).toHaveLength(1);
    controller.stop();
  });

  it('measures and uploads when the browser comes back online or the page wakes up', async () => {
    const { controller, server, env } = setup();
    await controller.start();
    await settle();
    expect(server.clockRequests).toBe(1);

    env.setOnline(false);
    expect(server.clockRequests).toBe(1); // nothing to do while offline
    env.setOnline(true);
    await settle();
    expect(server.clockRequests).toBe(2);

    server.script.push('network');
    await controller.queue.record({ type: 'finish' });
    await controller.queue.idle();
    expect(controller.queue.getState().pending).toBe(1);
    env.wake(); // screen on again: no waiting for the backoff
    await controller.queue.idle();
    await settle();
    expect(server.clockRequests).toBe(3);
    expect(controller.queue.getState().pending).toBe(0);
    controller.stop();
  });

  it('a renamed station is used for new records only', async () => {
    const { controller, server } = setup();
    server.defaultOutcome = 'network';
    await controller.queue.record({ type: 'finish' });
    controller.setStationName('Finish 2');
    await controller.queue.record({ type: 'finish' });
    expect((await controller.queue.listPending()).map((r) => r.stationName)).toEqual([
      'Finish',
      'Finish 2',
    ]);
    expect((await controller.queue.listPending()).map((r) => r.stationId)).toEqual([
      'st-1',
      'st-1',
    ]);
  });

  it('stop() ends the measurements, the uploads and the event listeners', async () => {
    const { controller, server, env } = setup();
    await controller.start();
    await settle();
    server.script.push('network');
    await controller.queue.record({ type: 'finish' });
    await controller.queue.idle();
    controller.stop();
    expect(env.pendingTimers()).toBe(0);

    const clockRequests = server.clockRequests;
    const uploads = server.requests.length;
    env.setOnline(true);
    env.wake();
    await env.advance(5 * 60_000);
    expect(server.clockRequests).toBe(clockRequests);
    expect(server.requests.length).toBe(uploads);
  });
});
