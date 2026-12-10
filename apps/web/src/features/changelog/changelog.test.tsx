import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ChangelogPage from './ChangelogPage';
import { ChangelogMarkdown, parseChangelog } from './markdown';
import { expectNoA11yViolations } from '../../test/axe';
import { renderWithProviders } from '../../test/render';

describe('parseChangelog', () => {
  it('drops the file title and groups headings, lists and paragraphs', () => {
    const blocks = parseChangelog(`# Changelog

## 1.1.0 (2026-12-10)

### Features

* one
* two

Plain text.
`);
    expect(blocks).toEqual([
      { kind: 'heading', level: 2, text: '1.1.0 (2026-12-10)' },
      { kind: 'heading', level: 3, text: 'Features' },
      { kind: 'list', items: ['one', 'two'] },
      { kind: 'paragraph', text: 'Plain text.' },
    ]);
  });

  it('starts a new list after another block', () => {
    const blocks = parseChangelog('- one\n\n- two');
    expect(blocks).toEqual([
      { kind: 'list', items: ['one'] },
      { kind: 'list', items: ['two'] },
    ]);
  });
});

describe('ChangelogMarkdown', () => {
  it('renders headings, lists, links, bold text and inline code', () => {
    render(
      <ChangelogMarkdown
        source={
          '## [1.1.0](https://example.org/compare)\n\n* **fix:** see `code` and [commit](https://example.org/c)'
        }
      />,
    );
    const heading = screen.getByRole('heading', { level: 2, name: '1.1.0' });
    expect(heading).toBeTruthy();
    expect(screen.getByRole('link', { name: '1.1.0' }).getAttribute('href')).toBe(
      'https://example.org/compare',
    );
    expect(screen.getByText('fix:').tagName).toBe('STRONG');
    expect(screen.getByText('code').tagName).toBe('CODE');
    expect(screen.getByRole('link', { name: 'commit' }).getAttribute('href')).toBe(
      'https://example.org/c',
    );
  });

  it('never turns the source into markup', () => {
    const { container } = render(
      <ChangelogMarkdown source={'[x](javascript:alert(1)) <script>alert(1)</script>'} />,
    );
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('<script>alert(1)</script>');
  });
});

describe('ChangelogPage', () => {
  it('shows the release notes from CHANGELOG.md', async () => {
    const { container } = renderWithProviders(<ChangelogPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Änderungen' })).toBeTruthy();
    // The file always starts with its own title, which the page does not repeat as a heading.
    expect(screen.queryByRole('heading', { level: 1, name: 'Changelog' })).toBeNull();
    expect(container.querySelector('h2')).not.toBeNull();
    await expectNoA11yViolations(container);
  });
});
