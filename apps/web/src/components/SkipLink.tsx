import type { MouseEvent, ReactNode } from 'react';
import './skip-link.css';

export interface SkipLinkProps {
  /** Id of the element to jump to; it needs `tabIndex={-1}` so that it can take focus. */
  targetId: string;
  children: ReactNode;
}

/**
 * First focusable element of the page, visible only while it has focus (WCAG 2.4.1). A plain
 * `#hash` link would change the router's location, so focus is moved by hand.
 */
export function SkipLink({ targetId, children }: SkipLinkProps) {
  const jump = (event: MouseEvent<HTMLAnchorElement>) => {
    const target = document.getElementById(targetId);
    if (target === null) return;
    event.preventDefault();
    target.focus();
    target.scrollIntoView?.();
  };
  return (
    <a className="skip-link" href={`#${targetId}`} onClick={jump}>
      {children}
    </a>
  );
}
