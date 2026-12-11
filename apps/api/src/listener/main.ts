/**
 * Entry point of the timer-box listener (roadmap 5.1).
 *
 * Run it next to the API (`node dist/listener/main.js`, script `listener`) on the machine that
 * reaches the timing hardware. It listens for lines over HTTP and/or TCP, parses them and posts
 * them as time records to `POST /api/events/:eventId/time-records` of the configured instance.
 * The configuration comes from the environment; see `docs/timer-listener.md`.
 */
import { createHash, randomUUID } from 'node:crypto';
import { createApiUploader } from './client.js';
import { readConfig } from './config.js';
import { createLogger } from './log.js';
import { parseLine } from './parse.js';
import { RecordQueue } from './queue.js';
import {
  startHttpLineServer,
  startTcpLineServer,
  type LineServer,
  type LineServerOptions,
} from './server.js';

async function main(): Promise<void> {
  const log = createLogger();
  const result = readConfig(process.env);
  if (!result.ok) {
    for (const error of result.errors) log.error(error);
    process.exitCode = 1;
    return;
  }
  const config = result.config;

  const uploader = config.dryRun
    ? undefined
    : createApiUploader({
        apiUrl: config.apiUrl,
        eventId: config.eventId,
        email: config.email,
        password: config.password,
        log,
      });
  if (uploader !== undefined) await uploader.login();

  const queue = new RecordQueue({
    upload:
      uploader === undefined
        ? (records) => {
            log.info('Dry run: not uploading.', { count: records.length });
            return Promise.resolve();
          }
        : (records) => uploader.upload(records),
    now: Date.now,
    newIdentifier: () => randomUUID(),
    // Stable per station name, so two listener instances with the same name share a station.
    stationId: `listener-${createHash('sha256').update(config.stationName).digest('hex').slice(0, 12)}`,
    stationName: config.stationName,
    batchMs: config.batchMs,
    log,
  });

  const onLine = (line: string): void => {
    const parsed = parseLine(line, {
      profile: config.profile,
      pattern: config.pattern,
      type: config.recordType,
      nowMs: Date.now(),
    });
    if (!parsed.ok) {
      log.warn('Ignoring line.', { line: line.slice(0, 200), reason: parsed.reason });
      return;
    }
    const record = queue.add(parsed);
    log.info('Record queued.', {
      type: record.type,
      startNumber: record.startNumber,
      transponderCode: record.transponderCode,
      deviceTapMs: record.deviceTapMs,
    });
  };

  const serverOptions = (port: number): LineServerOptions => ({
    port,
    onLine,
    log,
    ...(config.host !== undefined ? { host: config.host } : {}),
    ...(config.httpSecret !== undefined ? { secret: config.httpSecret } : {}),
  });
  const servers: LineServer[] = [];
  if (config.httpPort !== undefined) {
    servers.push(await startHttpLineServer(serverOptions(config.httpPort)));
  }
  if (config.tcpPort !== undefined) {
    servers.push(await startTcpLineServer(serverOptions(config.tcpPort)));
  }
  if (
    config.host === undefined &&
    (config.httpPort !== undefined || config.tcpPort !== undefined)
  ) {
    log.warn(
      'No LISTENER_HOST set: the line servers listen on all interfaces. ' +
        'Anyone who can reach the ports can post time lines; set LISTENER_HOST ' +
        'to the timing network address (and LISTENER_HTTP_SECRET for HTTP).',
    );
  }
  log.info('Timer listener started.', {
    api: config.apiUrl,
    event: config.eventId,
    station: config.stationName,
    profile: config.profile,
    httpPort: config.httpPort,
    tcpPort: config.tcpPort,
    host: config.host ?? 'all interfaces',
    httpSecret: config.httpSecret !== undefined ? 'set' : 'not set',
    dryRun: config.dryRun,
  });

  let stopping = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    log.info('Stopping.', { signal });
    await Promise.all(servers.map((server) => server.close()));
    await queue.stop();
    process.exit(0);
  };
  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

void main();
