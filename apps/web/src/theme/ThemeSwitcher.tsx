import { useEffect, useId, useState } from 'react';
import { ThemeIcon } from '../components/icons';
import { VisuallyHidden } from '../components/VisuallyHidden';
import { useI18n } from '../i18n';
import { applyTheme, loadTheme, parseTheme, saveTheme, type ThemeChoice } from './theme';
import './theme-switcher.css';

/**
 * Lets the visitor choose light, dark or the system setting (roadmap 6.3). The choice belongs
 * to the device, so it is stored locally and applied at once; a native select keeps it usable
 * with keyboard, touch and screen readers.
 */
export function ThemeSwitcher() {
  const { t } = useI18n();
  const id = useId();
  const [theme, setTheme] = useState<ThemeChoice>(() => loadTheme());

  useEffect(() => {
    if (theme !== 'system') return undefined;
    // While the choice is "system", a change of the operating system theme applies at once.
    const media = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
    if (media === undefined) return undefined;
    const onChange = () => {
      applyTheme('system');
    };
    media.addEventListener('change', onChange);
    return () => {
      media.removeEventListener('change', onChange);
    };
  }, [theme]);

  return (
    <div className="theme-switcher">
      <span className="theme-switcher__icon">
        <ThemeIcon />
      </span>
      <VisuallyHidden as="label" htmlFor={id}>
        {t('theme.label')}
      </VisuallyHidden>
      <select
        id={id}
        className="theme-switcher__select"
        value={theme}
        onChange={(event) => {
          const choice = parseTheme(event.target.value);
          setTheme(choice);
          saveTheme(choice);
          applyTheme(choice);
        }}
      >
        <option value="system">{t('theme.system')}</option>
        <option value="light">{t('theme.light')}</option>
        <option value="dark">{t('theme.dark')}</option>
      </select>
    </div>
  );
}
