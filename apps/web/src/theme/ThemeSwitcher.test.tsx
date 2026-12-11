import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('follows a change of the operating system theme while the choice is "system"', async () => {
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    const media = {
      matches: true,
      media: '(prefers-color-scheme: dark)',
      onchange: null,
      addEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => {
        listeners.add(listener);
      }),
      removeEventListener: vi.fn(
        (_type: string, listener: (event: MediaQueryListEvent) => void) => {
          listeners.delete(listener);
        },
      ),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(() => true),
    };
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => media),
    );

    const user = userEvent.setup();
    const view = renderWithProviders(<ThemeSwitcher />);
    expect(selectElement().value).toBe('system');
    expect(media.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    const onSystemChange = media.addEventListener.mock.calls[0]?.[1] as (
      event: MediaQueryListEvent,
    ) => void;

    // jsdom has no MediaQueryListEvent; the listener ignores its argument anyway.
    act(() => {
      onSystemChange({ matches: true } as MediaQueryListEvent);
    });
    expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBe('dark');

    media.matches = false;
    act(() => {
      onSystemChange({ matches: false } as MediaQueryListEvent);
    });
    expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBe('light');

    // An explicit choice no longer follows the system, and unmounting unsubscribes.
    await user.selectOptions(selectElement(), 'dark');
    expect(media.removeEventListener).toHaveBeenCalledWith('change', onSystemChange);

    await user.selectOptions(selectElement(), 'system');
    expect(media.addEventListener).toHaveBeenCalledTimes(2);
    view.unmount();
    expect(media.removeEventListener).toHaveBeenLastCalledWith('change', expect.any(Function));
    expect(media.removeEventListener).toHaveBeenCalledWith(
      'change',
      media.addEventListener.mock.calls[1]?.[1],
    );
  });
});
