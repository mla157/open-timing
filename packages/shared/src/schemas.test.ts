import { describe, expect, it } from 'vitest';
import { Ajv } from 'ajv';
import addFormats from 'ajv-formats';
import { registrationInputSchema, TIME_RESOLUTIONS, DEFAULT_TIME_RESOLUTION } from './index.js';

const ajv = new Ajv({ allErrors: true });
(addFormats as unknown as (a: Ajv) => void)(ajv);
const validate = ajv.compile(registrationInputSchema);

const valid = {
  firstName: 'Anna',
  lastName: 'Muster',
  birthDate: '1990-05-17',
  gender: 'female',
  contact: 'anna@example.org',
  consent: true,
};

describe('registrationInputSchema', () => {
  it('accepts a valid registration', () => {
    expect(validate(valid)).toBe(true);
  });

  it('names each invalid field', () => {
    expect(validate({ ...valid, firstName: '', birthDate: 'nope', consent: false })).toBe(false);
    const fields = (validate.errors ?? []).map((e) => e.instancePath);
    expect(fields).toEqual(expect.arrayContaining(['/firstName', '/birthDate', '/consent']));
  });

  it('rejects missing required fields', () => {
    const rest: Record<string, unknown> = { ...valid };
    delete rest['lastName'];
    expect(validate(rest)).toBe(false);
  });
});

describe('enums', () => {
  it('defaults to milliseconds resolution', () => {
    expect(TIME_RESOLUTIONS).toContain(DEFAULT_TIME_RESOLUTION);
    expect(DEFAULT_TIME_RESOLUTION).toBe('milliseconds');
  });
});
