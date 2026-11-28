/**
 * Configuration loading (Req 11.2, 11.3, 11.4, 11.10).
 * All settings come from environment variables; every optional one has a documented default.
 */
import path from 'node:path';

/** Thrown for a missing or invalid setting. `setting` names the environment variable. */
export class ConfigError extends Error {
  readonly setting: string;
  constructor(setting: string, problem: string) {
    super(`Invalid configuration: ${setting} ${problem}`);
    this.name = 'ConfigError';
    this.setting = setting;
  }
}

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export type DatabaseConfig = { kind: 'sqlite'; file: string } | { kind: 'postgres'; url: string };

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  password?: string;
  from: string;
}

export interface AppConfig {
  host: string;
  port: number;
  dataDir: string;
  database: DatabaseConfig;
  logLevel: LogLevel;
  /** Public base URL, used in links of emails (password reset). */
  publicUrl: string;
  /** Inactivity period after which a session expires, in ms (Req 10.3). */
  sessionTimeoutMs: number;
  /** Directory with the built PWA. Undefined: default location next to the API. */
  webDistDir?: string;
  trustProxy: boolean;
  smtp?: SmtpConfig;
}

export type Env = Readonly<Record<string, string | undefined>>;

/** Documented environment variables and defaults, for the reference documentation. */
export const ENV_DEFAULTS = {
  HOST: '0.0.0.0',
  PORT: '3000',
  DATA_DIR: './data',
  LOG_LEVEL: 'info',
  PUBLIC_URL: 'http://localhost:3000',
  SESSION_TIMEOUT_MINUTES: '60',
  TRUST_PROXY: 'false',
  SMTP_PORT: '587',
  SMTP_SECURE: 'false',
} as const;

function read(env: Env, name: string): string | undefined {
  const value = env[name]?.trim();
  return value === undefined || value === '' ? undefined : value;
}

function readInt(env: Env, name: string, def: string, min: number, max: number): number {
  const raw = read(env, name) ?? def;
  if (!/^\d+$/.test(raw)) throw new ConfigError(name, `must be an integer, got "${raw}"`);
  const n = Number(raw);
  if (n < min || n > max) throw new ConfigError(name, `must be between ${min} and ${max}`);
  return n;
}

function readBool(env: Env, name: string, def: string): boolean {
  const raw = (read(env, name) ?? def).toLowerCase();
  if (['true', '1', 'yes'].includes(raw)) return true;
  if (['false', '0', 'no'].includes(raw)) return false;
  throw new ConfigError(name, `must be true or false, got "${raw}"`);
}

function readUrl(env: Env, name: string, def: string, protocols: readonly string[]): string {
  const raw = read(env, name) ?? def;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError(name, `must be a valid URL, got "${raw}"`);
  }
  if (!protocols.includes(url.protocol)) {
    throw new ConfigError(name, `must use one of ${protocols.join(', ')}`);
  }
  return raw.replace(/\/+$/, '');
}

/** Parses and validates the environment. Throws {@link ConfigError} naming the setting. */
export function loadConfig(env: Env = process.env): AppConfig {
  const port = readInt(env, 'PORT', ENV_DEFAULTS.PORT, 0, 65535);
  const host = read(env, 'HOST') ?? ENV_DEFAULTS.HOST;
  const dataDir = path.resolve(read(env, 'DATA_DIR') ?? ENV_DEFAULTS.DATA_DIR);

  const logLevel = (read(env, 'LOG_LEVEL') ?? ENV_DEFAULTS.LOG_LEVEL).toLowerCase();
  if (!(LOG_LEVELS as readonly string[]).includes(logLevel)) {
    throw new ConfigError('LOG_LEVEL', `must be one of ${LOG_LEVELS.join(', ')}`);
  }

  const databaseUrl = read(env, 'DATABASE_URL');
  let database: DatabaseConfig;
  if (databaseUrl === undefined) {
    database = { kind: 'sqlite', file: path.join(dataDir, 'open-timing.db') };
  } else if (/^postgres(ql)?:\/\//i.test(databaseUrl)) {
    try {
      new URL(databaseUrl);
    } catch {
      throw new ConfigError('DATABASE_URL', 'is not a valid PostgreSQL connection URL');
    }
    database = { kind: 'postgres', url: databaseUrl };
  } else if (/^sqlite:/i.test(databaseUrl)) {
    const file = databaseUrl.replace(/^sqlite:(\/\/)?/i, '');
    if (file === '') throw new ConfigError('DATABASE_URL', 'sqlite: URL needs a file path');
    database = { kind: 'sqlite', file: file === ':memory:' ? file : path.resolve(file) };
  } else {
    throw new ConfigError('DATABASE_URL', 'must start with postgres://, postgresql:// or sqlite:');
  }

  const sessionMinutes = readInt(
    env,
    'SESSION_TIMEOUT_MINUTES',
    ENV_DEFAULTS.SESSION_TIMEOUT_MINUTES,
    1,
    60 * 24 * 365,
  );

  const smtpHost = read(env, 'SMTP_HOST');
  let smtp: SmtpConfig | undefined;
  if (smtpHost !== undefined) {
    const from = read(env, 'SMTP_FROM');
    if (from === undefined) throw new ConfigError('SMTP_FROM', 'is required when SMTP_HOST is set');
    const user = read(env, 'SMTP_USER');
    const password = read(env, 'SMTP_PASSWORD');
    if ((user === undefined) !== (password === undefined)) {
      throw new ConfigError(
        user === undefined ? 'SMTP_USER' : 'SMTP_PASSWORD',
        'must be set together with ' + (user === undefined ? 'SMTP_PASSWORD' : 'SMTP_USER'),
      );
    }
    smtp = {
      host: smtpHost,
      port: readInt(env, 'SMTP_PORT', ENV_DEFAULTS.SMTP_PORT, 1, 65535),
      secure: readBool(env, 'SMTP_SECURE', ENV_DEFAULTS.SMTP_SECURE),
      from,
      ...(user !== undefined && password !== undefined ? { user, password } : {}),
    };
  }

  const webDist = read(env, 'WEB_DIST_DIR');
  return {
    host,
    port,
    dataDir,
    database,
    logLevel: logLevel as LogLevel,
    publicUrl: readUrl(env, 'PUBLIC_URL', ENV_DEFAULTS.PUBLIC_URL, ['http:', 'https:']),
    sessionTimeoutMs: sessionMinutes * 60_000,
    trustProxy: readBool(env, 'TRUST_PROXY', ENV_DEFAULTS.TRUST_PROXY),
    ...(webDist !== undefined ? { webDistDir: path.resolve(webDist) } : {}),
    ...(smtp !== undefined ? { smtp } : {}),
  };
}
