import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n';
import { CopyButton } from './CopyButton';

afterEach(() => {
  vi.restoreAllMocks();
});

function renderButton(value = 'https://example.org/events/e1') {
  return render(
    <I18nProvider initialLocale="en">
      <CopyButton value={value} />
    </I18nProvider>,
  );
}

describe('CopyButton', () => {
  it('copies the value and confirms it', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    renderButton();
    await user.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(writeText).toHaveBeenCalledWith('https://example.org/events/e1');
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
  });

  it('reports a refused clipboard instead of failing silently', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    renderButton();
    await user.click(screen.getByRole('button', { name: 'Copy link' }));
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toContain('could not be copied');
    });
  });
});
