import type { ApiClient, DownloadedFile } from './client';
import type { EventView } from './types';

const enc = encodeURIComponent;

/** Publishing and exporting results, results access password (Req 7.4-7.7, 8.1, 8.5, 8.6). */
export function resultsApi(client: ApiClient) {
  const base = (eventId: string) => `/api/events/${enc(eventId)}`;
  const event = async (promise: Promise<{ event: EventView }>) => (await promise).event;

  return {
    /** The results appear at the public results URL (Req 7.4). */
    publish: (eventId: string) =>
      event(client.json<{ event: EventView }>('POST', `${base(eventId)}/results/publish`)),
    /** The public page shows "not yet published" again (Req 7.5). */
    unpublish: (eventId: string) =>
      event(client.json<{ event: EventView }>('POST', `${base(eventId)}/results/unpublish`)),
    /** Sets or replaces the password; sessions that had access lose it. */
    setAccessPassword: (eventId: string, password: string) =>
      event(
        client.json<{ event: EventView }>('PUT', `${base(eventId)}/access-password`, {
          body: { password },
        }),
      ),
    removeAccessPassword: (eventId: string) =>
      event(client.json<{ event: EventView }>('DELETE', `${base(eventId)}/access-password`)),

    /** Result exports with times at the event resolution, formatted for `locale` (Req 7.7, 19.8). */
    exportCsv: (eventId: string, locale?: string): Promise<DownloadedFile> =>
      client.file('GET', `${base(eventId)}/results.csv`, {
        ...(locale ? { query: { locale } } : {}),
      }),
    exportPdf: (eventId: string, locale?: string): Promise<DownloadedFile> =>
      client.file('GET', `${base(eventId)}/results.pdf`, {
        ...(locale ? { query: { locale } } : {}),
      }),
    /** The results as an Excel file (roadmap 3.4). */
    exportExcel: (eventId: string, locale?: string): Promise<DownloadedFile> =>
      client.file('GET', `${base(eventId)}/results.xlsx`, {
        ...(locale ? { query: { locale } } : {}),
      }),
    /**
     * Emails the public results link to every registered participant with an email contact.
     * Requires published results (409 `results_not_published` otherwise).
     */
    notify: (eventId: string) =>
      client.json<{ sent: number; skipped: number; failed: number }>(
        'POST',
        `${base(eventId)}/results/notify`,
      ),
    /** Links for `<a href download>`. */
    csvUrl: (eventId: string, locale?: string) =>
      client.url(`${base(eventId)}/results.csv`, { locale }),
    pdfUrl: (eventId: string, locale?: string) =>
      client.url(`${base(eventId)}/results.pdf`, { locale }),
  };
}
