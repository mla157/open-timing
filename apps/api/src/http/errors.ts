import type { FastifyError, FastifyInstance } from 'fastify';

/** An error that maps to an HTTP status and a machine-readable code. */
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly headers: Record<string, string> = {},
    readonly fields?: { field: string; message: string }[],
    /** Additional machine-readable properties merged into the response body. */
    readonly extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const unauthorized = (message = 'Authentication required.'): HttpError =>
  new HttpError(401, 'unauthorized', message);
export const forbidden = (message = 'You are not permitted to perform this action.'): HttpError =>
  new HttpError(403, 'forbidden', message);
export const notFound = (message = 'Not found.'): HttpError =>
  new HttpError(404, 'not_found', message);
export const conflict = (code: string, message: string): HttpError =>
  new HttpError(409, code, message);
export const badRequest = (code: string, message: string): HttpError =>
  new HttpError(400, code, message);

/** JSON schema of every error response, for the OpenAPI document. */
export const errorResponseSchema = {
  type: 'object',
  properties: {
    error: { type: 'string' },
    message: { type: 'string' },
    registrationId: { type: 'string' },
    fields: {
      type: 'array',
      items: {
        type: 'object',
        properties: { field: { type: 'string' }, message: { type: 'string' } },
      },
    },
  },
} as const;

interface ValidationIssue {
  instancePath?: string;
  message?: string;
  params?: { missingProperty?: string; additionalProperty?: string };
}

function fieldName(issue: ValidationIssue): string {
  const base = (issue.instancePath ?? '').replace(/^\//, '').replace(/\//g, '.');
  const extra = issue.params?.missingProperty ?? issue.params?.additionalProperty;
  return [base, extra].filter((s) => s !== undefined && s !== '').join('.') || '(body)';
}

/** Installs the error handler: validation errors list each invalid field (Req 1.3, 12.2). */
export function installErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError | HttpError, request, reply) => {
    if (error instanceof HttpError) {
      return reply
        .code(error.statusCode)
        .headers(error.headers)
        .send({
          error: error.code,
          message: error.message,
          ...(error.fields !== undefined ? { fields: error.fields } : {}),
          ...(error.extra ?? {}),
        });
    }
    const validation = (error as FastifyError).validation as ValidationIssue[] | undefined;
    if (validation !== undefined) {
      return reply.code(400).send({
        error: 'validation_error',
        message: 'The request is invalid.',
        fields: validation.map((v) => ({
          field: fieldName(v),
          message: v.message ?? 'invalid',
        })),
      });
    }
    const status = (error as FastifyError).statusCode ?? 500;
    if (status >= 500) {
      request.log.error({ err: error }, 'Unhandled error');
      return reply
        .code(500)
        .send({ error: 'internal_error', message: 'An internal error occurred.' });
    }
    return reply
      .code(status)
      .send({ error: (error as FastifyError).code ?? 'bad_request', message: error.message });
  });
}
