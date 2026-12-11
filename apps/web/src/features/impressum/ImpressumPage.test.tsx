import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '../../test/axe';
import { createFakeApi } from '../../test/fake-api';
import { renderWithProviders } from '../../test/render';
import ImpressumPage from './ImpressumPage';

const legal = {
  providerName: 'Radsportverein Musterstadt e.V.',
  representedBy: 'Vorstand: Max Mustermann',
  street: 'Musterstraße 1',
  postalCode: '12345',
  city: 'Musterstadt',
  country: 'Deutschland',
  email: 'info@example.org',
  phone: '+49 123 456789',
  registerCourt: 'Amtsgericht Musterstadt',
  registerNumber: 'VR 1234',
  vatId: 'DE123456789',
  responsiblePerson: 'Max Mustermann',
  disputeStatement: 'Wir nehmen nicht an Streitbeilegungsverfahren teil.',
};

function renderPage(meta: unknown, locale = 'de') {
  const fake = createFakeApi({ 'GET /api/meta': { body: meta } });
  const view = renderWithProviders(<ImpressumPage />, { api: fake.api, locale });
  return { fake, ...view };
}

describe('ImpressumPage', () => {
  it('shows the operator details required for a German Impressum', async () => {
    const { container } = renderPage({ version: '1.0.0', revision: null, legal });
    const page = await screen.findByRole('article');
    expect(screen.getByRole('heading', { level: 1, name: 'Impressum' })).toBeTruthy();
    expect(screen.getByText('Radsportverein Musterstadt e.V.')).toBeTruthy();
    expect(page.textContent).toContain('Musterstraße 1');
    expect(page.textContent).toContain('12345 Musterstadt');
    expect(screen.getByRole('link', { name: 'info@example.org' }).getAttribute('href')).toBe(
      'mailto:info@example.org',
    );
    expect(screen.getByRole('link', { name: '+49 123 456789' }).getAttribute('href')).toBe(
      'tel:+49123456789',
    );
    expect(screen.getByText('Amtsgericht Musterstadt')).toBeTruthy();
    expect(screen.getByText('VR 1234')).toBeTruthy();
    expect(screen.getByText(/DE123456789/)).toBeTruthy();
    expect(page.textContent).toContain('Max Mustermann');
    expect(screen.getByText('Wir nehmen nicht an Streitbeilegungsverfahren teil.')).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it('says that the notice is not configured instead of showing an invalid one', async () => {
    renderPage({ version: '1.0.0', revision: null, legal: null });
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Impressum nicht eingerichtet' }),
    ).toBeTruthy();
    expect(screen.getByText(/LEGAL_\*/)).toBeTruthy();
  });

  it('translates the page to English and notes that the German version is binding', async () => {
    renderPage({ version: '1.0.0', revision: null, legal }, 'en');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Legal notice (Impressum)' }),
    ).toBeTruthy();
    expect(screen.getByText('The German version is legally binding.')).toBeTruthy();
  });

  it('reports when the legal notice cannot be loaded', async () => {
    const fake = createFakeApi({
      'GET /api/meta': { status: 500, body: { error: 'internal_error', message: 'boom' } },
    });
    renderWithProviders(<ImpressumPage />, { api: fake.api });
    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: 'Impressum konnte nicht geladen werden',
      }),
    ).toBeTruthy();
  });
});
