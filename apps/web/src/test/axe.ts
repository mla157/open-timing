import axe from 'axe-core';
import { expect } from 'vitest';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

export interface AxeCheckOptions {
  /**
   * Check the whole document instead of the container, including the best-practice rules that
   * only make sense for a page: document title and language, one `main` landmark, a level-one
   * heading, content inside landmarks.
   */
  fullPage?: boolean;
}

/**
 * Fails when axe finds a WCAG 2.1 A/AA violation in `container`. The rendered DOM has no layout
 * or style sheet in jsdom, so colour contrast cannot be measured here: the colour tokens are
 * checked in styles/theme.test.ts instead.
 */
export async function expectNoA11yViolations(
  container: Element,
  { fullPage = false }: AxeCheckOptions = {},
): Promise<void> {
  const results = await axe.run(fullPage ? document.documentElement : container, {
    runOnly: { type: 'tag', values: fullPage ? [...WCAG_TAGS, 'best-practice'] : WCAG_TAGS },
    rules: { 'color-contrast': { enabled: false } },
  });
  const summary = results.violations.map((violation) => ({
    rule: violation.id,
    help: violation.help,
    targets: violation.nodes.map((node) => node.target.join(' ')),
  }));
  expect(summary).toEqual([]);
}
