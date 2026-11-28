/** Argon2id password hashing (Req 10.6). Parameters follow the OWASP minimum: 19 MiB, t=2, p=1. */
import { hash, verify } from '@node-rs/argon2';

export const ARGON2_OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 256;

/** Salted Argon2id hash in PHC string format (`$argon2id$v=19$m=...`). The salt is random. */
export function hashPassword(password: string): Promise<string> {
  // Algorithm defaults to Argon2id in @node-rs/argon2.
  return hash(password, ARGON2_OPTIONS);
}

/** False for a wrong password and for a malformed hash. */
export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}
