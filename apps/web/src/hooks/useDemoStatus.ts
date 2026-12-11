import { useEffect, useState } from 'react';
import { useApi, type Api, type DemoStatus } from '../api';

/**
 * The demo-mode status of this instance (roadmap 7.1), fetched once per API instance and cached:
 * the layout, the account page and the demo hint all need it. `undefined` means "not (yet) known" —
 * still loading, the request failed, or fetching was skipped; callers check `status?.enabled`.
 */
const cache = new WeakMap<Api, Promise<DemoStatus | undefined>>();

function load(api: Api): Promise<DemoStatus | undefined> {
  let pending = cache.get(api);
  if (pending === undefined) {
    pending = api.demo.status().catch(() => undefined);
    cache.set(api, pending);
  }
  return pending;
}

export function useDemoStatus(enabled = true): DemoStatus | undefined {
  const api = useApi();
  const [status, setStatus] = useState<DemoStatus>();

  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    void load(api).then((answer) => {
      if (active) setStatus(answer);
    });
    return () => {
      active = false;
    };
  }, [api, enabled]);

  return enabled ? status : undefined;
}
