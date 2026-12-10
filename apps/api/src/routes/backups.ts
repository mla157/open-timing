/** List and download the database backups in `DATA_DIR/backups` (administrators). */
import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { requireAction } from '../auth/guards.js';
import { backupPath, listBackups } from '../backup.js';
import type { AppContext } from '../context.js';
import { errorResponseSchema, notFound } from '../http/errors.js';

export function registerBackupRoutes(app: FastifyInstance, ctx: AppContext): void {
  const manage = requireAction('user.manage');

  app.get(
    '/api/backups',
    {
      preHandler: manage,
      schema: {
        tags: ['platform'],
        summary: 'List the database backups (administrator)',
        response: {
          200: {
            type: 'object',
            properties: {
              backups: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    filename: { type: 'string' },
                    createdAt: { type: 'integer' },
                    sizeBytes: { type: 'integer' },
                    format: { type: 'string', enum: ['sqlite', 'json'] },
                  },
                },
              },
            },
          },
        },
      },
    },
    async () => ({ backups: listBackups(ctx.config.dataDir) }),
  );

  app.get<{ Params: { filename: string } }>(
    '/api/backups/:filename',
    {
      preHandler: manage,
      schema: {
        tags: ['platform'],
        summary: 'Download a database backup (administrator)',
        params: {
          type: 'object',
          required: ['filename'],
          properties: {
            filename: {
              type: 'string',
              pattern: '^open-timing-[A-Za-z0-9.-]+\\.(sqlite|json)$',
            },
          },
        },
        response: { 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const file = backupPath(ctx.config.dataDir, request.params.filename);
      if (file === undefined) throw notFound('Backup not found.');
      const json = file.endsWith('.json');
      return reply
        .header('Content-Type', json ? 'application/json' : 'application/vnd.sqlite3')
        .header('Content-Disposition', `attachment; filename="${request.params.filename}"`)
        .send(fs.createReadStream(file));
    },
  );
}
