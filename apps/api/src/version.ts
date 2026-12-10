/** The version of the running instance, read from the repository's `package.json`. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Version reported by the API and the operations dashboard. The API lives two directories below
 * the root (`apps/api/{src,dist}`), both in the repository and in the Docker image and release
 * archive. The version is informational: never fail to start over it.
 */
export function readApiVersion(): string {
  try {
    const packageJson = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../../../package.json',
    );
    const parsed: unknown = JSON.parse(fs.readFileSync(packageJson, 'utf8'));
    if (typeof parsed === 'object' && parsed !== null && 'version' in parsed) {
      const version = (parsed as { version?: unknown }).version;
      if (typeof version === 'string' && version !== '') return version;
    }
  } catch {
    // Fall through to the placeholder below.
  }
  return '0.0.0';
}
