/** Small logger of the timer-box listener: one line per message on stderr, JSON details. */
export interface ListenerLogger {
  info(message: string, details?: Record<string, unknown>): void;
  warn(message: string, details?: Record<string, unknown>): void;
  error(message: string, details?: Record<string, unknown>): void;
}

type Level = 'info' | 'warn' | 'error';

export function createLogger(
  write: (line: string) => void = (line) => {
    process.stderr.write(line);
  },
): ListenerLogger {
  const log = (level: Level, message: string, details?: Record<string, unknown>): void => {
    const suffix = details === undefined ? '' : ` ${JSON.stringify(details)}`;
    write(`${new Date().toISOString()} ${level} ${message}${suffix}\n`);
  };
  return {
    info: (message, details) => {
      log('info', message, details);
    },
    warn: (message, details) => {
      log('warn', message, details);
    },
    error: (message, details) => {
      log('error', message, details);
    },
  };
}
