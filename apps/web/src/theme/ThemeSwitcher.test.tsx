import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../test/render';
import { ThemeSwitcher } from './ThemeSwitcher';
import { THEME_ATTRIBUTE, THEME_STORAGE_KEY } from './theme';

function selectElement(): HTMLSelectElement {
  return screen.getByRole('combobox', { name: 'Darstellung' }) as HTMLSelectElement;
}

describe('ThemeSwitcher (roadmap 6.3)', () => {
  it('stores the choice and applies it to the document at once', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ThemeSwitcher />);
    expect(selectElement().value).toBe('system');

    await user.selectOptions(selectElement(), 'dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBe('dark');

    await user.selectOptions(selectElement(), 'light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBe('light');
  });

  it('shows the choice stored on the device', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    renderWithProviders(<ThemeSwitcher />);
    expect(selectElement().value).toBe('dark');
  });
});
