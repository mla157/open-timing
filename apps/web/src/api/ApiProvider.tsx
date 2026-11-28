import { createContext, useContext, useState, type ReactNode } from 'react';
import { createApi, type Api } from './create-api';

const ApiContext = createContext<Api | undefined>(undefined);

/**
 * Provides the API to the app. Pages call `useApi()` instead of importing a global client, so
 * tests can pass an `Api` built on a fake `fetch`.
 */
export function ApiProvider({ api, children }: { api?: Api | undefined; children: ReactNode }) {
  const [own] = useState(() => api ?? createApi());
  return <ApiContext.Provider value={api ?? own}>{children}</ApiContext.Provider>;
}

export function useApi(): Api {
  const api = useContext(ApiContext);
  if (api === undefined) throw new Error('useApi needs an <ApiProvider>');
  return api;
}
