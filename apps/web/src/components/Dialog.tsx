import {
  useEffect,
  useId,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../i18n';
import './dialog.css';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function focusableIn(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (element) => !element.hasAttribute('hidden') && element.closest('[inert]') === null,
  );
}

let openDialogs = 0;

export interface DialogProps {
  open: boolean;
  /** Called on Escape, on the close button and on a click on the backdrop. */
  onClose: () => void;
  /** Name of the dialog; shown as its heading. */
  title: string;
  children: ReactNode;
  /** Buttons at the bottom, for example Cancel and Delete. */
  footer?: ReactNode;
  /** The element that gets focus when the dialog opens. Default: the first control. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Set to false for a decision that must not be dismissed by a stray click. */
  closeOnBackdrop?: boolean;
  /** Slide in from the side as a full-height drawer instead of a centred dialog. */
  drawer?: boolean;
}

/**
 * A modal dialog (WCAG 2.1.2, 2.4.3, 4.1.2): focus moves into it and is kept inside while Tab
 * is pressed, the page behind it is inert, Escape closes it, and focus returns to the control
 * that opened it.
 */
export function Dialog(props: DialogProps) {
  if (!props.open) return null;
  return createPortal(<DialogContent {...props} />, document.body);
}

function DialogContent({
  onClose,
  title,
  children,
  footer,
  initialFocusRef,
  closeOnBackdrop = true,
  drawer = false,
}: DialogProps) {
  const t = useT();
  const titleId = useId();
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overlay = overlayRef.current;
    const dialog = dialogRef.current;

    // Everything else on the page becomes unreachable for keyboard and screen readers.
    const made: Element[] = [];
    for (const element of Array.from(document.body.children)) {
      if (element === overlay || element.hasAttribute('inert')) continue;
      element.setAttribute('inert', '');
      made.push(element);
    }
    openDialogs += 1;
    document.documentElement.classList.add('dialog-open');

    const initial = initialFocusRef?.current ?? (dialog ? focusableIn(dialog)[0] : null) ?? dialog;
    initial?.focus();

    return () => {
      for (const element of made) element.removeAttribute('inert');
      openDialogs -= 1;
      if (openDialogs === 0) document.documentElement.classList.remove('dialog-open');
      if (opener?.isConnected === true) opener.focus();
    };
    // Runs when the dialog opens and closes. A new `initialFocusRef` must not steal focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || dialogRef.current === null) return;
    const items = focusableIn(dialogRef.current);
    const first = items[0];
    const last = items[items.length - 1];
    if (first === undefined || last === undefined) {
      event.preventDefault();
      dialogRef.current.focus();
    } else if (
      event.shiftKey &&
      (document.activeElement === first || document.activeElement === dialogRef.current)
    ) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const onBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    if (closeOnBackdrop && event.target === event.currentTarget) onClose();
  };

  return (
    // The overlay only forwards pointer clicks; keyboard users have Escape and the close button.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      ref={overlayRef}
      className={drawer ? 'dialog-overlay dialog-overlay--drawer' : 'dialog-overlay'}
      onClick={onBackdropClick}
      onKeyDown={onKeyDown}
    >
      <div
        ref={dialogRef}
        className={drawer ? 'dialog dialog--drawer' : 'dialog'}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="dialog__header">
          <h2 id={titleId} className="dialog__title">
            {title}
          </h2>
          <button
            type="button"
            className="dialog__close"
            aria-label={t('components.dialog.close')}
            onClick={onClose}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <div className="dialog__body">{children}</div>
        {footer === undefined ? null : <div className="dialog__footer">{footer}</div>}
      </div>
    </div>
  );
}
