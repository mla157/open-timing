import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, type AlertVariant } from '../../../components/Alert';

interface NoticeState {
  id: number;
  message: string;
  variant: AlertVariant;
}

export interface NoticeOptions {
  variant?: AlertVariant;
  /**
   * Moves keyboard focus to the message. Use it when the control that had focus is gone (a
   * deleted row), so a keyboard user lands next to what happened instead of at the page top.
   */
  focus?: boolean;
}

/**
 * A message about the result of an action ("Registration deleted"). It is announced to screen
 * readers (the alert has a live-region role) and can take focus.
 */
export function useNotice(): {
  notice: ReactNode;
  show: (message: string, options?: NoticeOptions) => void;
  clear: () => void;
} {
  const [state, setState] = useState<NoticeState | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const counter = useRef(0);
  const ref = useRef<HTMLDivElement>(null);

  const show = useCallback((message: string, options: NoticeOptions = {}) => {
    counter.current += 1;
    setState({ id: counter.current, message, variant: options.variant ?? 'success' });
    if (options.focus === true) setFocusRequest((n) => n + 1);
  }, []);
  const clear = useCallback(() => {
    setState(null);
  }, []);

  useEffect(() => {
    if (focusRequest > 0) ref.current?.focus();
  }, [focusRequest]);

  const notice =
    state === null ? null : (
      <div ref={ref} tabIndex={-1} className="admin-notice">
        <Alert key={state.id} variant={state.variant}>
          {state.message}
        </Alert>
      </div>
    );
  return { notice, show, clear };
}
