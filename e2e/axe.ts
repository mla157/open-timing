import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, type Page } from '@playwright/test';

const require = createRequire(import.meta.url);
// axe-core ships the browser bundle; injecting it keeps the check in the real browser, where
// the style sheets apply and colour contrast can actually be computed.
const axeScript = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

/** WCAG 2.0 and 2.1, levels A and AA (the `color-contrast` rule is part of AA). */
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

interface AxeNodeResult {
  target: string[];
  failureSummary?: string;
}

interface AxeViolation {
  id: string;
  impact?: string | null;
  help: string;
  nodes: AxeNodeResult[];
}

interface AxeResults {
  violations: AxeViolation[];
}

declare global {
  interface Window {
    axe?: {
      run(context?: unknown, options?: unknown): Promise<AxeResults>;
    };
  }
}

export interface AxeScanOptions {
  /** Selectors left out of the scan. */
  exclude?: readonly string[];
}

/**
 * Runs axe-core in the page and fails with one readable entry per violation.
 *
 * The jsdom suite in apps/web can only check the DOM; here the browser applies the style
 * sheets, so axe also checks colour contrast, rendered names and target sizes.
 */
export async function expectNoAxeViolations(
  page: Page,
  label: string,
  options: AxeScanOptions = {},
): Promise<void> {
  await page.addScriptTag({ content: axeScript });
  const exclude = [...(options.exclude ?? [])];
  const violations = await page.evaluate(
    async ({ exclude, tags }) => {
      const axe = window.axe;
      if (axe === undefined) throw new Error('axe was not injected');
      const context =
        exclude.length === 0 ? document : { exclude: exclude.map((selector) => [selector]) };
      const results = await axe.run(context, { runOnly: { type: 'tag', values: tags } });
      return results.violations.map((violation) => ({
        rule: violation.id,
        impact: violation.impact ?? 'unknown',
        help: violation.help,
        nodes: violation.nodes.map((node) => ({
          target: node.target.join(' '),
          summary: node.failureSummary ?? '',
        })),
      }));
    },
    { exclude, tags: WCAG_TAGS },
  );
  expect({ page: label, violations }).toEqual({ page: label, violations: [] });
}
