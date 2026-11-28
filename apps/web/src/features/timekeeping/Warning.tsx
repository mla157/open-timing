import { VisuallyHidden } from '../../components/VisuallyHidden';
import { WarningIcon } from '../../components/icons';
import { useT } from '../../i18n';

/**
 * A warning line inside a live region of the view. Like the `Alert`, it says "Warning" to screen
 * readers and has an icon, so the colour is not the only cue (WCAG 1.4.1). It has no live-region
 * role of its own, because the surrounding region announces it (a nested one would be read twice).
 */
export function Warning({ children }: { children: string }) {
  const t = useT();
  return (
    <p className="timekeeping-warning">
      <WarningIcon />
      <span>
        <VisuallyHidden>{t('components.alert.warning')}: </VisuallyHidden>
        {children}
      </span>
    </p>
  );
}
