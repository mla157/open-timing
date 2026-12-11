/**
 * Configuration of the timer-box listener (roadmap 5.1), read from the environment.
 *
 * Everything has a default except the API address of the instance, the event, and the login
 * of a user with the `timeRecord.record` permission on that event (a timekeeper with a grant
 * or the organizer).
 */
import type { RecordType } from '@open-timing/shared';
import { LINE_PROFILES, type LineProfileId } from './parse.js';

export interface ListenerConfig {
  /** Base URL of the open-timing instance, without a trailing slash. */
  readonly apiUrl: string;
  readonly eventId: string;
  readonly email: string;
  readonly password: string;
  /** Station name shown in the timekeeping view. */
  readonly stationName: string;
  readonly profile: LineProfileId;
  /** Regular expression for the custom profile. */
  readonly pattern?: string;
  /** Record type of lines without one. */
  readonly recordType: RecordType;
  /** HTTP port for posted lines; undefined disables it. */
  readonly httpPort?: number;
  /** TCP port for telnet-style lines; undefined disables it. */
  readonly tcpPort?: number;
  /**
   * Interface the line servers bind to; undefined listens on all interfaces.
   * Set it (for example `127.0.0.1` or the timing-LAN address) whenever the
   * ports must not be reachable from elsewhere.
   */
  readonly host?: string;
  /**
   * Shared secret the HTTP server requires in the `x-listener-secret` header
   * for posted lines; undefined accepts any poster. The TCP server cannot
   * authenticate — restrict it by host/firewall.
   */
  readonly httpSecret?: string;
  /** How long lines are collected before they are uploaded. */
  readonly batchMs: number;
  /** Parse and log only, upload nothing. */
  readonly dryRun: boolean;
}

export type ConfigResult =
  | { readonly ok: true; readonly config: ListenerConfig }
  | { readonly ok: false; readonly errors: readonly string[] };

function port(value: string | undefined, name: string, errors: string[]): number | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    errors.push(`${name} must be a port number between 1 and 65535.`);
    return undefined;
  }
  return parsed;
}

/** Reads the configuration; every problem is collected, not just the first. */
export function readConfig(env: Readonly<Record<string, string | undefined>>): ConfigResult {
  const errors: string[] = [];
  const required = (name: string): string => {
    const value = env[name]?.trim() ?? '';
    if (value === '') errors.push(`${name} is required.`);
    return value;
  };

  const apiUrl = (env['OPEN_TIMING_API_URL'] ?? 'http://localhost:3000').replace(/\/+$/, '');
  if (!/^https?:\/\//.test(apiUrl)) errors.push('OPEN_TIMING_API_URL must be an http(s) URL.');
  const eventId = required('OPEN_TIMING_EVENT_ID');
  const email = required('OPEN_TIMING_EMAIL');
  const password = required('OPEN_TIMING_PASSWORD');

  const profileRaw = env['LISTENER_PROFILE']?.trim() || 'time-number';
  if (!(LINE_PROFILES as readonly string[]).includes(profileRaw)) {
    errors.push(`LISTENER_PROFILE must be one of: ${LINE_PROFILES.join(', ')}.`);
  }
  const profile = profileRaw as LineProfileId;
  const pattern = env['LISTENER_PATTERN']?.trim();

  const typeRaw = env['LISTENER_TYPE']?.trim() || 'finish';
  if (typeRaw !== 'start' && typeRaw !== 'finish') {
    errors.push('LISTENER_TYPE must be start or finish.');
  }
  const recordType: RecordType = typeRaw === 'start' ? 'start' : 'finish';

  const httpPort = port(env['LISTENER_HTTP_PORT'] ?? '8081', 'LISTENER_HTTP_PORT', errors);
  const tcpPort = port(env['LISTENER_TCP_PORT'] ?? '8082', 'LISTENER_TCP_PORT', errors);
  if (httpPort === undefined && tcpPort === undefined) {
    errors.push('Enable at least one of LISTENER_HTTP_PORT and LISTENER_TCP_PORT.');
  }

  const hostRaw = env['LISTENER_HOST']?.trim() ?? '';
  const host = hostRaw === '' ? undefined : hostRaw;
  if (host !== undefined && !/^[A-Za-z0-9._-]+$/.test(host)) {
    errors.push('LISTENER_HOST must be an IP address or host name.');
  }
  const secretRaw = env['LISTENER_HTTP_SECRET']?.trim() ?? '';
  const httpSecret = secretRaw === '' ? undefined : secretRaw;

  const batchMsRaw = env['LISTENER_BATCH_MS']?.trim() || '1000';
  const batchMs = Number(batchMsRaw);
  if (!Number.isInteger(batchMs) || batchMs < 0) {
    errors.push('LISTENER_BATCH_MS must be a whole number of milliseconds.');
  }

  const stationName = env['LISTENER_STATION_NAME']?.trim() || 'Timer box';

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    config: {
      apiUrl,
      eventId,
      email,
      password,
      stationName,
      profile,
      ...(pattern !== undefined && pattern !== '' ? { pattern } : {}),
      recordType,
      ...(httpPort !== undefined ? { httpPort } : {}),
      ...(tcpPort !== undefined ? { tcpPort } : {}),
      ...(host !== undefined ? { host } : {}),
      ...(httpSecret !== undefined ? { httpSecret } : {}),
      batchMs,
      dryRun: env['LISTENER_DRY_RUN'] === '1' || env['LISTENER_DRY_RUN'] === 'true',
    },
  };
}
