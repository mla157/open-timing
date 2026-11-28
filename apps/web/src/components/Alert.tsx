import type { ReactNode } from 'react';
import { useT } from '../i18n';
import { ErrorIcon, InfoIcon, SuccessIcon, WarningIcon } from './icons';
import { VisuallyHidden } from './VisuallyHidden';
import './alert.css';

export type AlertVariant = 'info' | 'success' | 'warning' | 'error';

const ICONS = { info: InfoIcon, success: SuccessIcon, warning: WarningIcon, error: ErrorIcon };

export interface AlertProps {
  variant?: AlertVariant;
  title?: ReactNode;
  children: ReactNode;
}

/**
 * A message with a live region role: errors are announced at once (`alert`), the other
 * variants politely (`status`) (WCAG 4.1.3). The variant is also given as a hidden word and an
 * icon, so the meaning does not depend on colour alone (WCAG 1.4.1).
 */
export function Alert({ variant = 'info', title, children }: AlertProps) {
  const t = useT();
  const Icon = ICONS[variant];
  return (
    <div className={`alert alert--${variant}`} role={variant === 'error' ? 'alert' : 'status'}>
      <Icon />
      <div className="alert__body">
        <VisuallyHidden>{t(`components.alert.${variant}`)}: </VisuallyHidden>
        {title === undefined ? null : <p className="alert__title">{title}</p>}
        {children}
      </div>
    </div>
  );
}
