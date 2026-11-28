import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveDownloadedFile } from './download';

describe('saveDownloadedFile', () => {
  const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  const clicks: { download: string; href: string; inDocument: boolean }[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    clicks.length = 0;
    URL.createObjectURL = vi.fn(() => 'blob:file');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicks.push({ download: this.download, href: this.href, inDocument: this.isConnected });
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    URL.createObjectURL = original.create;
    URL.revokeObjectURL = original.revoke;
  });

  const file = (filename?: string) => ({
    blob: new Blob(['%PDF'], { type: 'application/pdf' }),
    contentType: 'application/pdf',
    ...(filename === undefined ? {} : { filename }),
  });

  it('downloads under the name of the server', () => {
    saveDownloadedFile(file('urkunde.pdf'), 'fallback.pdf');
    expect(clicks).toEqual([{ download: 'urkunde.pdf', href: 'blob:file', inDocument: true }]);
  });

  it('uses the fallback name when the server sent none', () => {
    saveDownloadedFile(file(), 'fallback.pdf');
    expect(clicks[0]?.download).toBe('fallback.pdf');
  });

  it('leaves nothing in the page and frees the object URL later', () => {
    saveDownloadedFile(file('a.pdf'), 'b.pdf');
    expect(document.querySelector('a[download]')).toBeNull();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(40_000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:file');
  });
});
