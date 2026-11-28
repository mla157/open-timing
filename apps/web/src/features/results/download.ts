import type { DownloadedFile } from '../../api';

/** How long the browser keeps the object URL. It has to outlive the start of the download. */
const REVOKE_AFTER_MS = 40_000;

/**
 * Hands a downloaded file to the browser's download handling (a "save as" or the downloads
 * bar) under the name the server sent, or `fallbackName`. The file is not opened in the page,
 * so the visitor stays on the results.
 */
export function saveDownloadedFile(file: DownloadedFile, fallbackName: string): void {
  const url = URL.createObjectURL(file.blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.filename ?? fallbackName;
  link.hidden = true;
  // Firefox only follows links that are part of the document.
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, REVOKE_AFTER_MS);
}
