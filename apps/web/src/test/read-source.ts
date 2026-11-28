import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Reads a file of `apps/web/src` as text, for tests that check style sheets. */
export function readSource(pathInSrc: string): string {
  return readFileSync(resolve(__dirname, '..', pathInSrc), 'utf8');
}
