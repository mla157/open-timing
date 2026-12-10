import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, useI18n } from './I18nProvider';
import { LanguageSwitcher } from './LanguageSwitcher';
import { expectNoA11yViolations } from '../test/axe';

function Probe() {
  const { t, locale, format } = useI18n();
  return (
    <p>
      {locale}|{t('common.save')}|{format.number(1234.5)}
    </p>
  );
}

function setBrowserLanguages(languages: string[]) {
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(languages);
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue(languages[0] ?? '');
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('I18nProvider', () => {
  it.each([
    [['de-DE', 'en'], 'de|Speichern|1.234,5'],
    [['en-US', 'de'], 'en|Save|1,234.5'],
    [['fr-FR'], /^fr\|Enregistrer\|1\s234,5$/],
    [['ja', 'it'], 'de|Speichern|1.234,5'],
  ])('selects the language from the browser preference %j (Req 13.2, 13.6)', (languages, text) => {
    setBrowserLanguages(languages);
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    );
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('sets the language of the document (WCAG 3.1.1)', () => {
    setBrowserLanguages(['en']);
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    );
    expect(document.documentElement.lang).toBe('en');
  });

  it('lets the visitor change the language and remembers the choice', async () => {
    setBrowserLanguages(['de']);
    const view = render(
      <I18nProvider>
        <LanguageSwitcher />
        <Probe />
      </I18nProvider>,
    );
    const select = screen.getByLabelText('Sprache');
    expect(Array.from((select as HTMLSelectElement).options).map((o) => o.textContent)).toEqual([
      'Deutsch',
      'English',
      'Français',
    ]);
    await userEvent.setup().selectOptions(select, 'en');
    expect(screen.getByText('en|Save|1,234.5')).toBeTruthy();
    expect(screen.getByLabelText('Language')).toBeTruthy();
    expect(document.documentElement.lang).toBe('en');

    // A later visit starts with the chosen language, whatever the browser prefers.
    view.unmount();
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    );
    expect(screen.getByText('en|Save|1,234.5')).toBeTruthy();
  });

  it('ignores a language that is not offered', () => {
    setBrowserLanguages(['de']);
    let setLocale: (locale: string) => void = () => undefined;
    function Capture() {
      setLocale = useI18n().setLocale;
      return <Probe />;
    }
    render(
      <I18nProvider>
        <Capture />
      </I18nProvider>,
    );
    act(() => {
      setLocale('xx');
    });
    expect(screen.getByText('de|Speichern|1.234,5')).toBeTruthy();
  });

  it('marks each option with its own language, so it is pronounced correctly (WCAG 3.1.2)', () => {
    render(
      <I18nProvider initialLocale="de">
        <LanguageSwitcher />
      </I18nProvider>,
    );
    expect(screen.getByRole('option', { name: 'English' }).getAttribute('lang')).toBe('en');
  });

  it('has an accessible language switcher', async () => {
    const { container } = render(
      <I18nProvider initialLocale="de">
        <LanguageSwitcher />
      </I18nProvider>,
    );
    await expectNoA11yViolations(container);
  });
});
