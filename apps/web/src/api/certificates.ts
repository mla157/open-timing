import type { ApiClient, DownloadedFile } from './client';

const enc = encodeURIComponent;

export type CertificateImageKind = 'logo' | 'background';

/** Certificate template and the combined PDF for organizers (Req 9.4, 9.5, 9.8). */
export function certificatesApi(client: ApiClient) {
  const image = (eventId: string) => `/api/events/${enc(eventId)}/certificate-image`;

  return {
    /** Uploads a PNG or JPEG (at most 2 MiB) as logo or background; replaces the previous image. */
    uploadImage: (eventId: string, kind: CertificateImageKind, file: Blob) =>
      client.json<undefined>('PUT', image(eventId), {
        query: { kind },
        rawBody: file,
        contentType: file.type,
      }),
    /** The stored image for a preview. The kind is in the `X-Certificate-Image-Kind` header. */
    imageUrl: (eventId: string) => client.url(image(eventId)),
    deleteImage: (eventId: string) => client.json<undefined>('DELETE', image(eventId)),

    /** One PDF with the certificates of all ranked registrations. 409 `no_ranked_results` if none. */
    combinedPdf: (eventId: string, locale?: string): Promise<DownloadedFile> =>
      client.file('GET', `/api/events/${enc(eventId)}/certificates.pdf`, {
        ...(locale ? { query: { locale } } : {}),
      }),
    combinedPdfUrl: (eventId: string, locale?: string) =>
      client.url(`/api/events/${enc(eventId)}/certificates.pdf`, { locale }),

    /**
     * One PDF page per registration with a start number (roadmap 1.5): the number, the name and
     * a QR that opens the participant lookup. 409 `no_start_numbers` when none has one.
     */
    startNumbersPdf: (eventId: string): Promise<DownloadedFile> =>
      client.file('GET', `/api/events/${enc(eventId)}/start-numbers.pdf`),
  };
}
