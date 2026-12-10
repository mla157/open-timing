import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { Loading } from '../../../components/Loading';
import { describeError, useT } from '../../../i18n';

export type LoadState<T> =
  { status: 'loading' } | { status: 'error'; error: unknown } | { status: 'ready'; data: T };

/**
 * Loads data when the component mounts and whenever `key` changes. A newer request replaces an
 * older one that is still running, so a slow answer never overwrites a fresh one.
 * `reload` fetches again without showing the loading state (the old data stays visible).
 */
export function useLoad<T>(key: string, load: () => Promise<T>) {
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });
  const [state, setState] = useState<LoadState<T>>({ status: 'loading' });
  const latest = useRef(0);

  const run = useCallback(async (showLoading: boolean) => {
    const mine = ++latest.current;
    if (showLoading) setState({ status: 'loading' });
    try {
      const data = await loadRef.current();
      if (mine === latest.current) setState({ status: 'ready', data });
    } catch (error) {
      if (mine === latest.current) setState({ status: 'error', error });
    }
  }, []);

  useEffect(() => {
    void run(true);
    return () => {
      // Ends the interest in a running request when the key changes or the page closes.
      latest.current += 1;
    };
  }, [key, run]);

  const reload = useCallback(() => run(false), [run]);
  const setData = useCallback((data: T) => {
    latest.current += 1;
    setState({ status: 'ready', data });
  }, []);

  return { state, reload, setData };
}

export interface LoadBoundaryProps<T> {
  state: LoadState<T>;
  /** Called by the retry button of the error message. */
  onRetry: () => void;
  /** Shown while loading instead of the spinner, for example table skeletons. */
  skeleton?: ReactNode;
  children: (data: T) => ReactNode;
}

/** Shows the loading indicator (or skeletons), an error with a retry button, or the content. */
export function LoadBoundary<T>({ state, onRetry, skeleton, children }: LoadBoundaryProps<T>) {
  const t = useT();
  if (state.status === 'loading') {
    return skeleton === undefined ? (
      <Loading />
    ) : (
      <div role="status" aria-label={t('common.loading')}>
        {skeleton}
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="stack">
        <Alert variant="error" title={t('admin.common.loadFailed')}>
          {describeError(t, state.error)}
        </Alert>
        <Button variant="secondary" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      </div>
    );
  }
  return <>{children(state.data)}</>;
}
