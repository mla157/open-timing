import { useT } from '../i18n';
import './loading.css';

/** A busy indicator that is also announced to screen readers. */
export function Loading({ label }: { label?: string | undefined }) {
  const t = useT();
  return (
    <div className="loading" role="status">
      <span className="loading__spinner" aria-hidden="true" />
      <span>{label ?? t('common.loading')}</span>
    </div>
  );
}
