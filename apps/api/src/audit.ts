import { randomUUID } from 'node:crypto';
import type { AppContext } from './context.js';
import type { Repositories } from './db/repositories.js';

export interface AuditInput {
  entity: string;
  entityId: string;
  action: string;
  userId?: string | undefined;
  previousValue?: unknown;
  /** Never put secrets (passwords, tokens) here. */
  details?: unknown;
}

/** Appends an audit entry (Req 12.7). Pass `repos` to join a transaction. */
export async function audit(
  ctx: AppContext,
  input: AuditInput,
  repos: Repositories = ctx.store.repos,
): Promise<void> {
  await repos.audit.append({
    id: randomUUID(),
    entity: input.entity,
    entityId: input.entityId,
    action: input.action,
    ...(input.userId !== undefined ? { userId: input.userId } : {}),
    ...(input.previousValue !== undefined ? { previousValue: input.previousValue } : {}),
    ...(input.details !== undefined ? { details: input.details } : {}),
    changedAt: ctx.now(),
  });
}
