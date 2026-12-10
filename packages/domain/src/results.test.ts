import { describe, expect, it } from 'vitest';
import { calculateResults, type ResultRecord, type ResultRegistration } from './results.js';

const registration: ResultRegistration = { id: 'r1', participationStatus: 'ok' };

const record = (type: 'start' | 'finish', effectiveTimeMs: number): ResultRecord => ({
  registrationId: 'r1',
  type,
  effectiveTimeMs,
  deleted: false,
});

describe('calculateResults', () => {
  it('computes the elapsed time when the finish follows the start', () => {
    const [result] = calculateResults(
      [registration],
      [record('start', 1000), record('finish', 2500)],
      'milliseconds',
    );
    expect(result).toMatchObject({
      registrationId: 'r1',
      status: 'ok',
      elapsedMsFull: 1500,
      elapsedTruncatedMs: 1500,
      overallRank: 1,
    });
  });

  it('treats a finish before the start as incomplete instead of ranking a negative time', () => {
    const [result] = calculateResults(
      [registration],
      [record('start', 2500), record('finish', 1000)],
      'milliseconds',
    );
    expect(result).toMatchObject({ registrationId: 'r1', status: 'incomplete' });
    expect(result?.elapsedMsFull).toBeUndefined();
    expect(result?.elapsedTruncatedMs).toBeUndefined();
    expect(result?.overallRank).toBeUndefined();
  });

  it('keeps a start without a finish as ok, without time or rank', () => {
    const [result] = calculateResults([registration], [record('start', 1000)], 'milliseconds');
    expect(result).toMatchObject({ registrationId: 'r1', status: 'ok' });
    expect(result?.elapsedMsFull).toBeUndefined();
    expect(result?.overallRank).toBeUndefined();
  });
});
