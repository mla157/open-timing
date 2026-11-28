import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from './axe';

/** Makes sure the accessibility checks of the other tests can fail at all. */
describe('axe helper', () => {
  it('reports a control without a name', async () => {
    const { container } = render(
      <form>
        <input type="text" />
        {/* Missing on purpose: the check must find it. */}
        {/* eslint-disable-next-line jsx-a11y/alt-text */}
        <img src="x.png" />
      </form>,
    );
    await expect(expectNoA11yViolations(container)).rejects.toThrow(/label|image-alt/);
  });

  it('reports a page without landmarks and heading only in full page mode', async () => {
    const { container } = render(<p>Hello</p>);
    await expectNoA11yViolations(container);
    await expect(expectNoA11yViolations(container, { fullPage: true })).rejects.toThrow();
  });

  it('accepts a labelled control', async () => {
    const { container } = render(
      <label>
        Name <input type="text" />
      </label>,
    );
    await expectNoA11yViolations(container);
  });
});
