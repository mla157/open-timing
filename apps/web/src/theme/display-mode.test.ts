import { describe, expect, it } from 'vitest';
import { isOutdoorMode, setOutdoorMode } from './display-mode';

describe('outdoor mode attribute (Req 20.1)', () => {
  it('switches the document between outdoor mode and the normal display', () => {
    expect(isOutdoorMode()).toBe(false);
    setOutdoorMode(true);
    expect(document.documentElement.getAttribute('data-outdoor')).toBe('true');
    expect(isOutdoorMode()).toBe(true);
    setOutdoorMode(false);
    expect(document.documentElement.hasAttribute('data-outdoor')).toBe(false);
    expect(isOutdoorMode()).toBe(false);
  });
});
