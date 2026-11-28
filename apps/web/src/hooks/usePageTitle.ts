import { useEffect } from 'react';

const APP_NAME = 'open-timing';

/**
 * Sets the document title of the page (WCAG 2.4.2). Every page calls it once with the text of
 * its heading; the layout announces the title after a navigation.
 */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} – ${APP_NAME}`;
  }, [title]);
}
