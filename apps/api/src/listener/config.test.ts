import { describe, expect, it } from 'vitest';
import { readConfig } from './config.js';

const REQUIRED = {
  OPEN_TIMING_EVENT_ID: 'ev1',
  OPEN_TIMING_EMAIL: 'keeper@example.org',
  OPEN_TIMING_PASSWORD: 'secret',
};

describe('timer listener configuration (roadmap 5.1)', () => {
  it('uses the defaults with only the required entries', () => {
    const result = readConfig(REQUIRED);
    if (!result.ok) throw new Error(result.errors.join('; '));
    expect(result.config).toMatchObject({
      apiUrl: 'http://localhost:3000',
      eventId: 'ev1',
      profile: 'time-number',
      recordType: 'finish',
      httpPort: 8081,
      tcpPort: 8082,
      batchMs: 1000,
      dryRun: false,
      stationName: 'Timer box',
    });
    expect(result.config.host).toBeUndefined();
    expect(result.config.httpSecret).toBeUndefined();
  });

  it('reads the bind host and the HTTP secret, and rejects an invalid host', () => {
    const result = readConfig({
      ...REQUIRED,
      LISTENER_HOST: '192.168.10.5',
      LISTENER_HTTP_SECRET: 'a-long-random-secret',
    });
    if (!result.ok) throw new Error(result.errors.join('; '));
    expect(result.config.host).toBe('192.168.10.5');
    expect(result.config.httpSecret).toBe('a-long-random-secret');

    const bad = readConfig({ ...REQUIRED, LISTENER_HOST: 'bad host/name' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.join('\n')).toContain('LISTENER_HOST');
  });

  it('collects every missing or invalid entry', () => {
    const result = readConfig({ LISTENER_PROFILE: 'nope', LISTENER_TYPE: 'lap' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const text = result.errors.join('\n');
    expect(text).toContain('OPEN_TIMING_EVENT_ID');
    expect(text).toContain('OPEN_TIMING_EMAIL');
    expect(text).toContain('OPEN_TIMING_PASSWORD');
    expect(text).toContain('LISTENER_PROFILE');
    expect(text).toContain('LISTENER_TYPE');
  });

  it('rejects invalid ports and batch sizes, and needs at least one server', () => {
    const result = readConfig({
      ...REQUIRED,
      LISTENER_HTTP_PORT: '0',
      LISTENER_TCP_PORT: '70000',
      LISTENER_BATCH_MS: '-5',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.join('\n')).toMatch(/HTTP_PORT[\s\S]*TCP_PORT[\s\S]*BATCH_MS/);
  });

  it('reads the custom profile, station and dry run', () => {
    const result = readConfig({
      ...REQUIRED,
      LISTENER_PROFILE: 'custom',
      LISTENER_PATTERN: '^(?<time>.*)$',
      LISTENER_STATION_NAME: 'Ziel 2',
      LISTENER_TYPE: 'start',
      LISTENER_HTTP_PORT: '',
      LISTENER_DRY_RUN: 'true',
      OPEN_TIMING_API_URL: 'https://timing.example.org/',
    });
    if (!result.ok) throw new Error(result.errors.join('; '));
    expect(result.config).toMatchObject({
      apiUrl: 'https://timing.example.org',
      profile: 'custom',
      pattern: '^(?<time>.*)$',
      stationName: 'Ziel 2',
      recordType: 'start',
      tcpPort: 8082,
      dryRun: true,
    });
    expect(result.config.httpPort).toBeUndefined();
  });
});
