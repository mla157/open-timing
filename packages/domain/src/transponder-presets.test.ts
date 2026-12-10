import { describe, expect, it } from 'vitest';
import {
  findTransponderPreset,
  matchTransponderPreset,
  TRANSPONDER_PRESETS,
} from './transponder-presets.js';

describe('transponder presets (roadmap 5.3)', () => {
  it('has unique ids and positive values', () => {
    expect(new Set(TRANSPONDER_PRESETS.map((p) => p.id)).size).toBe(TRANSPONDER_PRESETS.length);
    for (const preset of TRANSPONDER_PRESETS) {
      expect(preset.label).not.toBe('');
      expect(preset.intervalMs).toBeGreaterThanOrEqual(0);
      expect(preset.codeLength).toBeGreaterThan(0);
    }
  });

  it('finds a preset by id', () => {
    const first = TRANSPONDER_PRESETS[0];
    expect(first).toBeDefined();
    expect(findTransponderPreset(first?.id ?? '')).toBe(first);
    expect(findTransponderPreset('nope')).toBeUndefined();
  });

  it('matches an event setting back to its preset only when both values agree', () => {
    const preset = TRANSPONDER_PRESETS[0];
    if (preset === undefined) throw new Error('no preset');
    expect(matchTransponderPreset(preset.intervalMs, preset.codeLength)).toBe(preset);
    expect(matchTransponderPreset(preset.intervalMs, preset.codeLength + 1)).toBeUndefined();
    expect(matchTransponderPreset(undefined, preset.codeLength)).toBeUndefined();
    expect(matchTransponderPreset(preset.intervalMs, undefined)).toBeUndefined();
  });
});
