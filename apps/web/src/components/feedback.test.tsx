import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '../test/axe';
import { renderWithProviders } from '../test/render';
import { Alert } from './Alert';
import { ErrorSummary } from './ErrorSummary';
import { TextField } from './TextField';

describe('Alert', () => {
  it('announces errors at once and everything else politely (WCAG 4.1.3)', () => {
    renderWithProviders(
      <>
        <Alert variant="error">Saving failed</Alert>
        <Alert variant="success">Saved</Alert>
        <Alert variant="warning">Careful</Alert>
        <Alert>Note</Alert>
      </>,
    );
    expect(screen.getByRole('alert').textContent).toContain('Saving failed');
    expect(screen.getAllByRole('status')).toHaveLength(3);
  });

  it('names the kind of message in words, not only by color (WCAG 1.4.1)', () => {
    renderWithProviders(<Alert variant="warning">Careful</Alert>, { locale: 'en' });
    expect(screen.getByRole('status').textContent).toContain('Warning');
  });

  it('has no accessibility violations', async () => {
    const { container } = renderWithProviders(
      <>
        <Alert variant="error" title="Failed">
          Details
        </Alert>
        <Alert variant="info">Info</Alert>
      </>,
    );
    await expectNoA11yViolations(container);
  });
});

describe('ErrorSummary', () => {
  it('renders nothing without errors', () => {
    const { container } = renderWithProviders(<ErrorSummary errors={[]} />);
    expect(container.textContent).toBe('');
  });

  it('is an alert that takes focus, so it is read and reachable', () => {
    renderWithProviders(<ErrorSummary errors={[{ message: 'Enter a name', targetId: 'name' }]} />);
    const summary = screen.getByRole('alert');
    expect(document.activeElement).toBe(summary);
    expect(summary.textContent).toContain('Bitte korrigieren Sie die folgenden Eingaben');
  });

  it('links each message to its control and moves focus there on click', async () => {
    renderWithProviders(
      <>
        <ErrorSummary errors={[{ message: 'Enter a last name', targetId: 'last-name' }]} />
        <TextField id="last-name" label="Last name" error="Enter a last name" />
      </>,
    );
    await userEvent.setup().click(screen.getByRole('link', { name: 'Enter a last name' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Last name'));
  });

  it('has no accessibility violations', async () => {
    const { container } = renderWithProviders(
      <>
        <ErrorSummary
          errors={[{ message: 'Enter a name', targetId: 'name' }, { message: 'Server error' }]}
        />
        <TextField id="name" label="Name" error="Enter a name" />
      </>,
    );
    await expectNoA11yViolations(container);
  });
});
