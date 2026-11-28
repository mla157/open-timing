import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../test/axe';
import { readSource } from '../test/read-source';
import { renderWithProviders } from '../test/render';
import { Button, LinkButton } from './Button';

describe('Button', () => {
  it('is a button that does not submit a form unless asked to (Req 13)', () => {
    const onSubmit = vi.fn((event: { preventDefault(): void }) => {
      event.preventDefault();
    });
    renderWithProviders(
      <form onSubmit={onSubmit}>
        <Button>Plain</Button>
        <Button type="submit">Send</Button>
      </form>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Plain' }));
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('can be used with the keyboard', async () => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<Button onClick={onClick}>Record</Button>);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Record' }));
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('does nothing while disabled', async () => {
    const onClick = vi.fn();
    renderWithProviders(
      <Button disabled onClick={onClick}>
        Save
      </Button>,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Save' }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('renders a link that looks like a button', () => {
    renderWithProviders(<LinkButton to="/login">Log in</LinkButton>);
    expect(screen.getByRole('link', { name: 'Log in' }).getAttribute('href')).toBe('/login');
  });

  it('has no accessibility violations', async () => {
    const { container } = renderWithProviders(
      <>
        <Button>Primary</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="danger" disabled>
          Delete
        </Button>
        <LinkButton to="/">Home</LinkButton>
      </>,
    );
    await expectNoA11yViolations(container);
  });

  it('is at least 44 x 44 CSS pixels, also in outdoor mode (Req 6.2, 20)', () => {
    // jsdom has no layout, so the rule is checked in the style sheets.
    const button = readSource('components/button.css');
    expect(button).toMatch(/\.button\s*{[^}]*min-height:\s*var\(--target-size\)/);
    expect(button).toMatch(/\.button\s*{[^}]*min-width:\s*var\(--target-size\)/);
    const theme = readSource('styles/theme.css');
    const size = /:root\s*{[^}]*--target-size:\s*([\d.]+)rem/.exec(theme)?.[1];
    expect(Number(size) * 16).toBeGreaterThanOrEqual(44);
    const outdoor = /data-outdoor[^{]*{[^}]*--target-size:\s*([\d.]+)rem/.exec(theme)?.[1];
    expect(Number(outdoor) * 16).toBeGreaterThanOrEqual(44);
  });
});
