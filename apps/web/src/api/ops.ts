import type { ApiClient } from './client';
import type { OpsStatus } from './types';

/** State of the running instance for the operations dashboard (administrator). */
export function opsApi(client: ApiClient) {
  return {
    status: () => client.json<OpsStatus>('GET', '/api/ops'),
  };
}
