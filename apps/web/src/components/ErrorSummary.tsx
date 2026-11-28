import { useEffect, useId, useRef, type MouseEvent } from 'react';
import { useT } from '../i18n';
import './error-summary.css';

export interface ErrorSummaryItem {
  /** Id of the control with the problem. The link in the summary moves focus to it. */
  targetId?: string | undefined;
  message: string;
}

export interface ErrorSummaryProps {
  errors: readonly ErrorSummaryItem[];
  /** Heading of the summary. Defaults to "Please correct the following entries". */
  title?: string | undefined;
  /**
   * Focus moves to the summary on mount and whenever this value changes. Pass the number of
   * submit attempts, so that a second failed submit is announced again.
   */
  focusKey?: string | number | undefined;
}

/**
 * The list of problems after a failed submit (WCAG 3.3.1, 3.3.3). It is an alert, takes focus,
 * and links each message to its control. Renders nothing while there are no errors.
 */
export function ErrorSummary({ errors, title, focusKey }: ErrorSummaryProps) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const hasErrors = errors.length > 0;

  useEffect(() => {
    if (hasErrors) ref.current?.focus();
  }, [hasErrors, focusKey]);

  if (!hasErrors) return null;

  const focusTarget = (event: MouseEvent<HTMLAnchorElement>, targetId: string) => {
    const target = document.getElementById(targetId);
    if (target === null) return;
    event.preventDefault();
    target.focus();
    target.scrollIntoView?.({ block: 'center' });
  };

  return (
    <div ref={ref} className="error-summary" role="alert" tabIndex={-1} aria-labelledby={titleId}>
      <h2 id={titleId} className="error-summary__title">
        {title ?? t('components.errorSummary.title')}
      </h2>
      <ul className="error-summary__list">
        {errors.map((error, index) => (
          <li key={`${error.targetId ?? ''}-${index}`}>
            {error.targetId === undefined ? (
              error.message
            ) : (
              <a
                href={`#${error.targetId}`}
                onClick={(event) => {
                  focusTarget(event, error.targetId ?? '');
                }}
              >
                {error.message}
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
