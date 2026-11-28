import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '../test/axe';
import { renderWithProviders } from '../test/render';
import { Checkbox } from './Checkbox';
import { Fieldset } from './Fieldset';
import { Select } from './Select';
import { TextArea } from './TextArea';
import { TextField } from './TextField';

/** The elements that an `aria-describedby` attribute points to, as text. */
function describedBy(element: HTMLElement): string[] {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? `(missing #${id})`);
}

describe('TextField', () => {
  it('names the input by its label', () => {
    renderWithProviders(<TextField label="First name" />);
    expect(screen.getByLabelText('First name').tagName).toBe('INPUT');
  });

  it('ties the error to the input and marks it invalid (WCAG 3.3.1)', () => {
    renderWithProviders(<TextField label="Birth date" error="Enter a valid date" />);
    const input = screen.getByLabelText('Birth date');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const messages = describedBy(input);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('Enter a valid date');
    // The error is also announced as an error, not only colored.
    expect(messages[0]).toContain('Fehler');
  });

  it('ties hint and error together, in that order', () => {
    renderWithProviders(<TextField label="Email" hint="We never share it" error="Required" />);
    const messages = describedBy(screen.getByLabelText('Email'));
    expect(messages[0]).toBe('We never share it');
    expect(messages[1]).toContain('Required');
  });

  it('has no aria-invalid and no description without hint and error', () => {
    renderWithProviders(<TextField label="Name" />);
    const input = screen.getByLabelText('Name');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(input.hasAttribute('aria-describedby')).toBe(false);
  });

  it('marks a required field for assistive technology and visually', () => {
    renderWithProviders(<TextField label="Last name" required />);
    const input = screen.getByLabelText(/Last name/);
    expect((input as HTMLInputElement).required).toBe(true);
    expect(screen.getByText('*').getAttribute('aria-hidden')).toBe('true');
  });

  it('gives every field its own ids', () => {
    renderWithProviders(
      <>
        <TextField label="One" error="a" />
        <TextField label="Two" error="b" />
      </>,
    );
    expect(screen.getByLabelText('One').id).not.toBe(screen.getByLabelText('Two').id);
    expect(describedBy(screen.getByLabelText('One'))[0]).toContain('a');
    expect(describedBy(screen.getByLabelText('Two'))[0]).toContain('b');
  });

  it('uses the language of the page for the error prefix', () => {
    renderWithProviders(<TextField label="Name" error="Required" />, { locale: 'en' });
    expect(describedBy(screen.getByLabelText('Name'))[0]).toContain('Error');
  });
});

describe('form controls', () => {
  it('Select, TextArea and Checkbox wire label, hint and error the same way', () => {
    renderWithProviders(
      <>
        <Select
          label="Gender"
          error="Choose one"
          placeholder="Please choose"
          options={[
            { value: 'male', label: 'male' },
            { value: 'female', label: 'female' },
          ]}
        />
        <TextArea label="Notes" hint="Optional" />
        <Checkbox label="I agree" required error="Consent is required" />
      </>,
    );
    const select = screen.getByLabelText('Gender');
    expect(select.getAttribute('aria-invalid')).toBe('true');
    expect(describedBy(select)[0]).toContain('Choose one');
    expect(describedBy(screen.getByLabelText('Notes'))).toEqual(['Optional']);
    const checkbox = screen.getByRole('checkbox', { name: /I agree/ });
    expect(checkbox.getAttribute('aria-invalid')).toBe('true');
    expect(describedBy(checkbox)[0]).toContain('Consent is required');
  });

  it('a Fieldset names a group of checkboxes', () => {
    renderWithProviders(
      <Fieldset legend="Roles" error="Choose at least one role">
        <Checkbox label="Organizer" />
        <Checkbox label="Timekeeper" />
      </Fieldset>,
    );
    const group = screen.getByRole('group', { name: 'Roles' });
    expect(describedBy(group)[0]).toContain('Choose at least one role');
  });

  it('has no accessibility violations, with and without errors', async () => {
    const { container } = renderWithProviders(
      <form>
        <TextField label="First name" required hint="As on your passport" />
        <TextField label="Birth date" type="date" error="Enter a valid date" />
        <Select label="Gender" options={[{ value: 'male', label: 'male' }]} />
        <TextArea label="Notes" />
        <Checkbox label="I agree" required hint="See the privacy notice" />
        <Fieldset legend="Roles">
          <Checkbox label="Organizer" />
        </Fieldset>
      </form>,
    );
    await expectNoA11yViolations(container);
  });
});
