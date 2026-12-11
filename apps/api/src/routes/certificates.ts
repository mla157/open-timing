/**
 * Certificate (Urkunde) templates and PDFs (Req 8.1, 9.1-9.8).
 *
 * PDF library: pdf-lib (pure JavaScript, no native code or headless browser). Text uses the
 * built-in Helvetica font, so characters outside Latin-1/WinAnsi print as `?`.
 */
import { Buffer } from 'node:buffer';
import type { Event } from '@open-timing/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { audit } from '../audit.js';
import { loadManagedEvent } from '../auth/event-access.js';
import { requireAction } from '../auth/guards.js';
import { accessRequired, hasResultsAccess } from '../auth/results-access.js';
import type { AppContext } from '../context.js';
import { buildResultLines, isCertificateEligible } from '../events/results-view.js';
import { HttpError, badRequest, errorResponseSchema, notFound } from '../http/errors.js';
import { formatDocumentDate, languageOf, resolveLocale } from '../http/locale.js';
import {
  DEFAULT_CERTIFICATE_TEXT,
  MAX_IMAGE_BYTES,
  MAX_PNG_PIXELS,
  assertDecodableImage,
  certificateData,
  createCertificatesPdf,
  createStartNumbersPdf,
  sniffImage,
} from '../pdf/certificate-pdf.js';
import { eventParams } from './schemas.js';

/**
 * Public certificate downloads allowed per client address and 10 minutes. More are answered with
 * 429 for 10 minutes. Generating a PDF is comparatively expensive, and this endpoint is public.
 */
export const CERTIFICATE_RATE_LIMIT = 20;

const localeQuery = { type: 'string', maxLength: 35 } as const;

function templateFor(template: string | undefined, locale: string): string {
  if (template !== undefined && template.trim() !== '') return template;
  return languageOf(locale) === 'en' ? DEFAULT_CERTIFICATE_TEXT.en : DEFAULT_CERTIFICATE_TEXT.de;
}

/** The event as printed on a certificate: its date in the language of the document (Req 13.5). */
function printedEvent(event: Event, locale: string): Event {
  return { ...event, date: formatDocumentDate(event.date, locale) };
}

/** The public lookup link of a participant, for the QR on the certificate (roadmap 1.5). */
function lookupQr(
  ctx: AppContext,
  eventId: string,
  line: { startNumber?: number },
): { text: string } | undefined {
  if (line.startNumber === undefined) return undefined;
  return {
    text: `${ctx.config.publicUrl}/events/${encodeURIComponent(eventId)}/lookup?startNumber=${line.startNumber}`,
  };
}

export function registerCertificateRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { repos } = ctx.store;
  const manage = requireAction('results.manage');

  /** Counts every download request, successful or not, so probing cannot be used to bypass it. */
  const limitCertificateRequests = async (request: FastifyRequest): Promise<void> => {
    const key = `certificate:${request.ip}`;
    const status = await ctx.certificateLimiter.check(key);
    const after = status.blocked ? status : await ctx.certificateLimiter.recordFailure(key);
    if (!after.blocked) return;
    const seconds = Math.max(1, Math.ceil(((after.blockedUntil ?? ctx.now()) - ctx.now()) / 1000));
    throw new HttpError(
      429,
      'too_many_requests',
      'Too many certificate requests. Try again later.',
      {
        'Retry-After': String(seconds),
      },
    );
  };

  app.addContentTypeParser(
    ['image/png', 'image/jpeg'],
    { parseAs: 'buffer', bodyLimit: MAX_IMAGE_BYTES + 1 },
    (_request, body, done) => {
      done(null, body);
    },
  );

  // --- template image (Req 9.4) -------------------------------------------------------------

  app.put<{
    Params: { eventId: string };
    Querystring: { kind: 'logo' | 'background' };
    Body: Buffer;
  }>(
    '/api/events/:eventId/certificate-image',
    {
      // Authorize before the (up to 2 MiB) body is read.
      onRequest: manage,
      bodyLimit: MAX_IMAGE_BYTES + 1,
      schema: {
        tags: ['certificates'],
        summary:
          'Upload the certificate logo or background image as the raw request body (Content-Type image/png or image/jpeg, at most 2 MiB, PNG at most 9 megapixels). SVG and other types are rejected with 415. Replaces the previous image.',
        consumes: ['image/png', 'image/jpeg'],
        params: eventParams,
        querystring: {
          type: 'object',
          required: ['kind'],
          additionalProperties: false,
          properties: { kind: { type: 'string', enum: ['logo', 'background'] } },
        },
        response: {
          204: { type: 'null' },
          400: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
          413: errorResponseSchema,
          415: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const bytes = request.body;
      if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
        throw badRequest('invalid_image', 'The request body must be a PNG or JPEG image.');
      }
      if (bytes.length > MAX_IMAGE_BYTES) {
        throw new HttpError(413, 'image_too_large', 'The image must not exceed 2 MiB.');
      }
      const mimeType = sniffImage(bytes);
      const declared = request.headers['content-type']?.split(';')[0]?.trim();
      if (mimeType === undefined || mimeType !== declared) {
        throw badRequest(
          'invalid_image',
          'The file is not a PNG or JPEG image of the declared type.',
        );
      }
      try {
        await assertDecodableImage(mimeType, bytes);
      } catch {
        throw badRequest(
          'invalid_image',
          `The image could not be read or is too large (a PNG may have at most ${MAX_PNG_PIXELS / 1_000_000} megapixels).`,
        );
      }
      await ctx.store.transaction(async (r) => {
        await r.certificateImages.replace({
          eventId: event.id,
          kind: request.query.kind,
          mimeType,
          data: bytes.toString('base64'),
          createdAt: ctx.now(),
        });
        await audit(
          ctx,
          {
            entity: 'event',
            entityId: event.id,
            action: 'certificate.image.set',
            userId: request.auth?.user.id,
            details: { kind: request.query.kind, bytes: bytes.length },
          },
          r,
        );
      });
      return reply.code(204).send();
    },
  );

  app.get<{ Params: { eventId: string } }>(
    '/api/events/:eventId/certificate-image',
    {
      preHandler: manage,
      schema: {
        tags: ['certificates'],
        summary:
          'The certificate image (preview); the kind is in the X-Certificate-Image-Kind header',
        params: eventParams,
        response: { 403: errorResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const image = await repos.certificateImages.find(event.id);
      if (image === undefined) throw notFound('No certificate image.');
      return reply
        .type(image.mimeType)
        .header('X-Certificate-Image-Kind', image.kind)
        .send(Buffer.from(image.data, 'base64'));
    },
  );

  app.delete<{ Params: { eventId: string } }>(
    '/api/events/:eventId/certificate-image',
    {
      preHandler: manage,
      schema: {
        tags: ['certificates'],
        summary: 'Remove the certificate image',
        params: eventParams,
        response: { 204: { type: 'null' }, 403: errorResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      await ctx.store.transaction(async (r) => {
        await r.certificateImages.delete(event.id);
        await audit(
          ctx,
          {
            entity: 'event',
            entityId: event.id,
            action: 'certificate.image.remove',
            userId: request.auth?.user.id,
          },
          r,
        );
      });
      return reply.code(204).send();
    },
  );

  // --- start-number printout (roadmap 1.5) ----------------------------------------------------

  app.get<{ Params: { eventId: string } }>(
    '/api/events/:eventId/start-numbers.pdf',
    {
      preHandler: manage,
      schema: {
        tags: ['certificates'],
        summary:
          'One PDF page per registration with a start number: the number in large type, the name, and a QR that opens the public participant lookup.',
        params: eventParams,
        response: { 403: errorResponseSchema, 404: errorResponseSchema, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const registrations = (await repos.registrations.listByEvent(event.id)).filter(
        (r) => r.startNumber !== undefined && !r.anonymized,
      );
      if (registrations.length === 0) {
        throw new HttpError(
          409,
          'no_start_numbers',
          'No registration has a start number yet. Generate the start list first.',
        );
      }
      const cards = registrations
        .sort((a, b) => (a.startNumber ?? 0) - (b.startNumber ?? 0))
        .map((r) => ({
          startNumber: r.startNumber ?? 0,
          name: `${r.firstName} ${r.lastName}`.trim(),
          event: event.name,
          date: formatDocumentDate(event.date, 'de'),
          ...(ctx.config.publicUrl !== ''
            ? {
                qr: `${ctx.config.publicUrl}/events/${encodeURIComponent(event.id)}/lookup?startNumber=${r.startNumber}`,
              }
            : {}),
        }));
      const pdf = await createStartNumbersPdf(cards);
      await audit(ctx, {
        entity: 'event',
        entityId: event.id,
        action: 'start_numbers.print',
        userId: request.auth?.user.id,
        details: { count: cards.length },
      });
      return reply
        .type('application/pdf')
        .header('Content-Disposition', `attachment; filename="start-numbers-${event.id}.pdf"`)
        .send(Buffer.from(pdf));
    },
  );

  // --- combined PDF for organizers (Req 9.8) --------------------------------------------------

  app.get<{ Params: { eventId: string }; Querystring: { locale?: string } }>(
    '/api/events/:eventId/certificates.pdf',
    {
      preHandler: manage,
      schema: {
        tags: ['certificates'],
        summary:
          'One PDF with the certificates of all ranked registrations (DNS, DNF, DSQ and incomplete are left out), one page each',
        params: eventParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { locale: localeQuery },
        },
        response: { 403: errorResponseSchema, 404: errorResponseSchema, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      const locale = resolveLocale(request.query.locale, request.headers['accept-language']);
      const lines = (await buildResultLines(repos, event, locale, { abbreviate: false })).filter(
        isCertificateEligible,
      );
      if (lines.length === 0) {
        throw new HttpError(409, 'no_ranked_results', 'There are no ranked results yet.');
      }
      const pdf = await createCertificatesPdf(
        lines.map((l) => ({
          data: certificateData(printedEvent(event, locale), l),
          ...(lookupQr(ctx, event.id, l) !== undefined ? { qr: lookupQr(ctx, event.id, l) } : {}),
        })),
        templateFor(event.certificateTemplate, locale),
        await repos.certificateImages.find(event.id),
        event.certificateLayout ?? 'landscape',
      );
      await audit(ctx, {
        entity: 'event',
        entityId: event.id,
        action: 'certificate.export.all',
        userId: request.auth?.user.id,
        details: { count: lines.length },
      });
      return reply
        .type('application/pdf')
        .header('Content-Disposition', `attachment; filename="certificates-${event.id}.pdf"`)
        .send(Buffer.from(pdf));
    },
  );

  // --- single certificate for visitors (Req 8.1, 9.1-9.3, 9.6, 9.7) -------------------------

  app.post<{
    Params: { eventId: string; registrationId: string };
    Querystring: { locale?: string };
  }>(
    '/api/public/events/:eventId/certificates/:registrationId',
    {
      preValidation: limitCertificateRequests,
      schema: {
        tags: ['public'],
        summary:
          'Certificate PDF of one participant. Only for published results, with access if a password is set, certificates enabled and a valid ranked result. Rate limited per client address.',
        params: {
          type: 'object',
          properties: { eventId: { type: 'string' }, registrationId: { type: 'string' } },
        },
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { locale: localeQuery },
        },
        response: { 401: errorResponseSchema, 404: errorResponseSchema, 429: errorResponseSchema },
        security: [],
      },
    },
    async (request, reply) => {
      const event = await repos.events.findById(request.params.eventId);
      if (event === undefined) throw notFound('Event not found.');
      if (!event.resultsPublished) {
        throw new HttpError(404, 'not_published', 'The results are not yet published.');
      }
      if (!hasResultsAccess(request, event)) throw accessRequired();
      if (!event.certificatesEnabled) {
        throw new HttpError(404, 'certificates_disabled', 'Certificates are not available.');
      }
      const locale = resolveLocale(request.query.locale, request.headers['accept-language']);
      const lines = await buildResultLines(repos, event, locale, {
        abbreviate: event.abbreviateNames === true,
      });
      const line = lines.find((l) => l.registrationId === request.params.registrationId);
      if (line === undefined || !isCertificateEligible(line)) {
        throw new HttpError(404, 'certificate_not_available', 'No certificate is available.');
      }
      const pdf = await createCertificatesPdf(
        [
          {
            data: certificateData(printedEvent(event, locale), line),
            ...(lookupQr(ctx, event.id, line) !== undefined
              ? { qr: lookupQr(ctx, event.id, line) }
              : {}),
          },
        ],
        templateFor(event.certificateTemplate, locale),
        await repos.certificateImages.find(event.id),
        event.certificateLayout ?? 'landscape',
      );
      return reply
        .type('application/pdf')
        .header(
          'Content-Disposition',
          `attachment; filename="certificate-${line.registrationId}.pdf"`,
        )
        .send(Buffer.from(pdf));
    },
  );
}
