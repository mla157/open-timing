import { useEffect, useId, useState } from 'react';
import { useI18n } from '../../i18n';
import { findNextStart, formatCountdown, formatTimeOfDay } from './clock';
import { participantName, type Participant } from './display-records';
import type { SyncEnvironment } from './sync';

/** Update interval of the display: tenths of a second need a refresh every 100 ms. */
const TICK_MS = 100;

/** The device clock, refreshed every tick. Uses the timers of the environment (fakeable). */
function useDeviceNow(env: Pick<SyncEnvironment, 'now' | 'timers'>): number {
  const [now, setNow] = useState(() => env.now());
  useEffect(() => {
    let timer = 0;
    const tick = () => {
      setNow(env.now());
      timer = env.timers.setTimeout(tick, TICK_MS);
    };
    setNow(env.now());
    timer = env.timers.setTimeout(tick, TICK_MS);
    return () => {
      env.timers.clearTimeout(timer);
    };
  }, [env]);
  return now;
}

export interface ClockDisplayProps {
  env: Pick<SyncEnvironment, 'now' | 'timers'>;
  /** The clock offset in use (server minus device); 0 without a measurement (Req 18.14). */
  offsetMs: number;
  /** Countdown mode (Req 6.7). */
  countdown: boolean;
  /** Scheduled starts, earliest first (`startSchedule`). */
  schedule: readonly Participant[];
}

/**
 * The current time of day, corrected by the clock offset, and in countdown mode the time
 * remaining until the next scheduled start (Req 6.7). Both are large, and fill the width of the
 * screen in outdoor mode (Req 20.3). The clock is not a live region: it would be read ten times
 * a second.
 */
export function ClockDisplay({ env, offsetMs, countdown, schedule }: ClockDisplayProps) {
  const { t, format } = useI18n();
  const nowId = useId();
  const countdownId = useId();
  const deviceNow = useDeviceNow(env);
  const now = deviceNow + offsetMs;
  const next = countdown ? findNextStart(schedule, now) : undefined;
  return (
    <section className="timekeeping-clock">
      <div className="timekeeping-clock__block">
        <span id={nowId} className="timekeeping-clock__label">
          {t('timekeeping.clock.now')}
        </span>
        <span role="timer" aria-labelledby={nowId} className="timekeeping-clock__value">
          {formatTimeOfDay(format, now, 1)}
        </span>
      </div>
      {countdown ? (
        <div className="timekeeping-clock__block">
          <span id={countdownId} className="timekeeping-clock__label">
            {t('timekeeping.clock.countdown')}
          </span>
          {next?.startTime === undefined ? (
            <span className="timekeeping-clock__detail">{t('timekeeping.clock.noNextStart')}</span>
          ) : (
            <>
              <span role="timer" aria-labelledby={countdownId} className="timekeeping-clock__value">
                {formatCountdown(next.startTime - now)}
              </span>
              <span className="timekeeping-clock__detail">
                {t('timekeeping.clock.nextStart', {
                  number: next.startNumber ?? 0,
                  name: participantName(next),
                  time: formatTimeOfDay(format, next.startTime, 0),
                })}
              </span>
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}
