import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../test/axe';
import { renderWithProviders } from '../test/render';
import { notifyOfflineReady, notifyUpdateReady, resetPwaState } from './register';
import { UpdatePrompt } from './UpdatePrompt';

beforeEach(() => {
  resetPwaState();
});

describe('UpdatePrompt', () => {
  it('shows nothing until there is news', () => {
    const { container } = renderWithProviders(<UpdatePrompt />);
    expect(container.textContent).toBe('');
  });

  it('offers a new version and only applies it on request', async () => {
    const apply = vi.fn();
    const { container } = renderWithProviders(<UpdatePrompt />);
    act(() => {
      notifyUpdateReady(apply);
    });
    expect(screen.getByRole('status').textContent).toContain('Eine neue Version');
    expect(apply).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Jetzt aktualisieren' }));
    expect(apply).toHaveBeenCalledOnce();
  });

  it('tells that the app now works offline, and the notice can be dismissed', async () => {
    renderWithProviders(<UpdatePrompt />, { locale: 'en' });
    act(() => {
      notifyOfflineReady();
    });
    expect(screen.getByRole('status').textContent).toContain('without a network connection');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Dismiss notice' }));
    expect(screen.queryByRole('status')).toBeNull();
  });
});
