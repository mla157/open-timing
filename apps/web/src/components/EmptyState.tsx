import { LinkButton } from './Button';
import './empty-state.css';

export interface EmptyStateProps {
  title: string;
  /** One sentence that says what to do next. */
  hint?: string;
  /** The one action that solves the empty state. */
  action?: { to: string; label: string };
}

/**
 * The designed "nothing here yet": icon, one sentence and, when there is one obvious next step,
 * its button. Replaces the plain text that lists used to show when they are empty.
 */
export function EmptyState({ title, hint, action }: EmptyStateProps) {
  return (
    <div className="empty-state">
      <svg
        className="empty-state__icon"
        width="28"
        height="28"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5Z" />
        <path d="M3 7.5 12 12l9-4.5M12 12v9" />
      </svg>
      <p className="empty-state__title">{title}</p>
      {hint === undefined ? null : <p className="empty-state__hint">{hint}</p>}
      {action === undefined ? null : (
        <LinkButton to={action.to} variant="primary">
          {action.label}
        </LinkButton>
      )}
    </div>
  );
}
