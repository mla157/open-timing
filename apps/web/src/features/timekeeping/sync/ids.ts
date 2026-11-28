/**
 * Identifiers generated on the device: `recordIdentifier` of a time record (Req 18.11) and the
 * station identifier (Req 18.3). Both are random UUIDs (version 4).
 */

const HEX = '0123456789abcdef';

function formatUuid(bytes: Uint8Array): string {
  // Version 4, variant 10xx (RFC 4122).
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  let out = '';
  for (let i = 0; i < 16; i += 1) {
    const byte = bytes[i] ?? 0;
    if (i === 4 || i === 6 || i === 8 || i === 10) out += '-';
    out += HEX.charAt(byte >> 4) + HEX.charAt(byte & 0x0f);
  }
  return out;
}

/**
 * A new UUID. Uses `crypto.randomUUID()`, which browsers only offer in secure contexts (HTTPS,
 * localhost). A self-hosted instance on plain HTTP in a local network falls back to
 * `crypto.getRandomValues()`, which works everywhere, and as a last resort to `Math.random()`.
 */
export function newUuid(cryptoSource: Partial<Crypto> | null = globalThis.crypto): string {
  if (typeof cryptoSource?.randomUUID === 'function') return cryptoSource.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof cryptoSource?.getRandomValues === 'function') {
    cryptoSource.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return formatUuid(bytes);
}

/** The `recordIdentifier` of a new time record. */
export function newRecordIdentifier(): string {
  return newUuid();
}
