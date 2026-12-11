import { useId } from 'react';
import { GlobeIcon } from '../components/icons';
import { VisuallyHidden } from '../components/VisuallyHidden';
import { useI18n } from './I18nProvider';
import './language-switcher.css';

/**
 * Lets the visitor change the language (Req 13.2). A native select keeps it usable with
 * keyboard, touch and screen readers, and scales to any number of added languages.
 * Each option carries its own `lang`, so a screen reader pronounces it correctly.
 */
export function LanguageSwitcher() {
  const { locale, setLocale, locales, t } = useI18n();
  const id = useId();
  return (
    <div className="language-switcher">
      <span className="language-switcher__icon">
        <GlobeIcon />
      </span>
      <VisuallyHidden as="label" htmlFor={id}>
        {t('language.label')}
      </VisuallyHidden>
      <select
        id={id}
        className="language-switcher__select"
        value={locale}
        onChange={(event) => {
          setLocale(event.target.value);
        }}
      >
        {locales.map((l) => (
          <option key={l.code} value={l.code} lang={l.code}>
            {l.name}
          </option>
        ))}
      </select>
    </div>
  );
}
