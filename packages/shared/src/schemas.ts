import { GENDERS } from './enums.js';

/**
 * JSON Schema (draft-07 compatible) for the registration form. Used by the API
 * as the Fastify route body schema and by the frontend for client-side
 * validation, so both sides apply the same rules (Req 1.3, 4.2, 12.2).
 */
export const registrationInputSchema = {
  $id: 'RegistrationInput',
  type: 'object',
  additionalProperties: false,
  required: ['firstName', 'lastName', 'birthDate', 'gender', 'contact', 'consent'],
  properties: {
    firstName: { type: 'string', minLength: 1, maxLength: 100, pattern: '\\S' },
    lastName: { type: 'string', minLength: 1, maxLength: 100, pattern: '\\S' },
    birthDate: { type: 'string', format: 'date' },
    gender: { type: 'string', enum: [...GENDERS] },
    contact: { type: 'string', minLength: 1, maxLength: 254, pattern: '\\S' },
    consent: { type: 'boolean', const: true },
  },
} as const;
