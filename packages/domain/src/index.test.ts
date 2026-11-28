import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { packageName } from './index.js';

describe('workspace smoke test', () => {
  it('exports the package name', () => {
    expect(packageName).toBe('@open-timing/domain');
  });

  it('runs fast-check properties with at least 100 iterations', () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer(), (a, b) => a + b === b + a),
      { numRuns: 100 },
    );
  });
});
