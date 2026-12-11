import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.js';

function settingOf(env: Record<string, string>): string {
  try {
    loadConfig(env);
  } catch (err) {
    if (err instanceof ConfigError) return err.setting;
    throw err;
  }
  return '(no error)';
}

describe('loadConfig', () => {
  it('applies documented defaults for an empty environment (Req 11.2, 11.5)', () => {
    const config = loadConfig({});
    expect(config.host).toBe('0.0.0.0');
    expect(config.port).toBe(3000);
    expect(config.logLevel).toBe('info');
    expect(config.sessionTimeoutMs).toBe(60 * 60_000);
    expect(config.absoluteSessionTimeoutMs).toBe(10080 * 60_000);
    expect(config.trustProxy).toBe(false);
    expect(config.smtp).toBeUndefined();
    expect(config.backupGenerations).toBe(5);
    expect(config.rateLimitStore).toBe('memory');
    expect(config.dataDir).toBe(path.resolve('./data'));
    expect(config.database).toEqual({
      kind: 'sqlite',
      file: path.join(path.resolve('./data'), 'open-timing.db'),
    });
  });

  it('places the default database in the configured data directory (Req 11.4)', () => {
    const config = loadConfig({ DATA_DIR: '/var/lib/ot' });
    expect(config.database).toEqual({
      kind: 'sqlite',
      file: path.join(path.resolve('/var/lib/ot'), 'open-timing.db'),
    });
  });

  it('selects PostgreSQL by connection URL', () => {
    const config = loadConfig({ DATABASE_URL: 'postgres://u:p@db:5432/ot' });
    expect(config.database).toEqual({ kind: 'postgres', url: 'postgres://u:p@db:5432/ot' });
  });

  it('reads the Impressum details when the legal notice is configured', () => {
    const legal = loadConfig({
      LEGAL_PROVIDER_NAME: 'Radsportverein Musterstadt e.V.',
      LEGAL_REPRESENTED_BY: 'Vorstand: Max Mustermann',
      LEGAL_STREET: 'Musterstraße 1',
      LEGAL_POSTAL_CODE: '12345',
      LEGAL_CITY: 'Musterstadt',
      LEGAL_EMAIL: 'info@example.org',
      LEGAL_PHONE: '+49 123 456789',
      LEGAL_REGISTER_COURT: 'Amtsgericht Musterstadt',
      LEGAL_REGISTER_NUMBER: 'VR 1234',
      LEGAL_VAT_ID: 'DE123456789',
      LEGAL_RESPONSIBLE_PERSON: 'Max Mustermann',
    }).legal;
    expect(legal).toEqual({
      providerName: 'Radsportverein Musterstadt e.V.',
      representedBy: 'Vorstand: Max Mustermann',
      street: 'Musterstraße 1',
      postalCode: '12345',
      city: 'Musterstadt',
      country: 'Deutschland',
      email: 'info@example.org',
      phone: '+49 123 456789',
      registerCourt: 'Amtsgericht Musterstadt',
      registerNumber: 'VR 1234',
      vatId: 'DE123456789',
      responsiblePerson: 'Max Mustermann',
    });
  });

  it('leaves the legal notice unset without LEGAL_* variables', () => {
    expect(loadConfig({}).legal).toBeUndefined();
  });

  it('reads SMTP settings when SMTP_HOST is set (Req 11.10)', () => {
    const config = loadConfig({
      SMTP_HOST: 'mail.example.org',
      SMTP_FROM: 'timing@example.org',
      SMTP_USER: 'u',
      SMTP_PASSWORD: 'p',
      SMTP_SECURE: 'true',
      SMTP_PORT: '465',
    });
    expect(config.smtp).toEqual({
      host: 'mail.example.org',
      port: 465,
      secure: true,
      from: 'timing@example.org',
      user: 'u',
      password: 'p',
    });
  });

  it('treats blank values as unset and trims whitespace', () => {
    const config = loadConfig({ PORT: '  ', HOST: ' 127.0.0.1 ' });
    expect(config.port).toBe(3000);
    expect(config.host).toBe('127.0.0.1');
  });

  it('strips a trailing slash from PUBLIC_URL', () => {
    expect(loadConfig({ PUBLIC_URL: 'https://t.example.org/' }).publicUrl).toBe(
      'https://t.example.org',
    );
  });

  it.each([
    ['PORT', { PORT: 'abc' }],
    ['PORT', { PORT: '70000' }],
    ['LOG_LEVEL', { LOG_LEVEL: 'loud' }],
    ['DATABASE_URL', { DATABASE_URL: 'mysql://x' }],
    ['DATABASE_URL', { DATABASE_URL: 'sqlite:' }],
    ['SESSION_TIMEOUT_MINUTES', { SESSION_TIMEOUT_MINUTES: '0' }],
    ['SESSION_TIMEOUT_MINUTES', { SESSION_TIMEOUT_MINUTES: '-5' }],
    ['SESSION_ABSOLUTE_TIMEOUT_MINUTES', { SESSION_ABSOLUTE_TIMEOUT_MINUTES: '0' }],
    ['SESSION_ABSOLUTE_TIMEOUT_MINUTES', { SESSION_ABSOLUTE_TIMEOUT_MINUTES: '1.5' }],
    ['PUBLIC_URL', { PUBLIC_URL: 'not a url' }],
    ['PUBLIC_URL', { PUBLIC_URL: 'ftp://x.example.org' }],
    ['TRUST_PROXY', { TRUST_PROXY: 'maybe' }],
    ['SMTP_FROM', { SMTP_HOST: 'mail.example.org' }],
    ['SMTP_PASSWORD', { SMTP_HOST: 'h', SMTP_FROM: 'a@b.c', SMTP_USER: 'u' }],
    ['SMTP_PORT', { SMTP_HOST: 'h', SMTP_FROM: 'a@b.c', SMTP_PORT: '0' }],
    ['SMTP_SECURE', { SMTP_HOST: 'h', SMTP_FROM: 'a@b.c', SMTP_SECURE: 'x' }],
    ['BACKUP_GENERATIONS', { BACKUP_GENERATIONS: '-1' }],
    ['BACKUP_GENERATIONS', { BACKUP_GENERATIONS: 'many' }],
    ['RATE_LIMIT_STORE', { RATE_LIMIT_STORE: 'file' }],
    ['LEGAL_PROVIDER_NAME', { LEGAL_STREET: 'Musterstraße 1' }],
    ['LEGAL_STREET', { LEGAL_PROVIDER_NAME: 'Verein' }],
    [
      'LEGAL_EMAIL',
      {
        LEGAL_PROVIDER_NAME: 'Verein',
        LEGAL_STREET: 'Musterstraße 1',
        LEGAL_POSTAL_CODE: '12345',
        LEGAL_CITY: 'Musterstadt',
      },
    ],
    [
      'LEGAL_EMAIL',
      {
        LEGAL_PROVIDER_NAME: 'Verein',
        LEGAL_STREET: 'Musterstraße 1',
        LEGAL_POSTAL_CODE: '12345',
        LEGAL_CITY: 'Musterstadt',
        LEGAL_EMAIL: 'not-an-email',
      },
    ],
  ])('rejects an invalid or missing setting and names %s (Req 11.3)', (setting, env) => {
    expect(settingOf(env)).toBe(setting);
  });

  it('accepts the database-backed rate-limit store', () => {
    expect(loadConfig({ RATE_LIMIT_STORE: 'database' }).rateLimitStore).toBe('database');
  });

  it('puts the setting name in the error message', () => {
    expect(() => loadConfig({ PORT: 'x' })).toThrow(/PORT/);
  });
});
