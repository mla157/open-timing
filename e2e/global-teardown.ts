import fs from 'node:fs';

/** Removes the throw-away database of the run (see playwright.config.ts). */
export default function globalTeardown(): void {
  const dir = process.env['OT_E2E_DATA_DIR'];
  if (dir === undefined || dir === '') return;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows may still hold the SQLite file while the web server shuts down; the directory is
    // in the temporary folder either way.
  }
}
