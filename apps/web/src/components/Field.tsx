import { useId, type ReactNode } from 'react';
import { useT } from '../i18n';
import { ErrorIcon } from './icons';
import { VisuallyHidden } from './VisuallyHidden';
import './field.css';

export interface FieldMessages {
  /** Help shown before the control and read together with it. */
  hint?: ReactNode;
  /** The problem with the entry. Shown after the control and read together with it. */
  error?: string | undefined;
}

function present(node: ReactNode): boolean {
  return node !== undefined && node !== null && node !== false && node !== '';
}

/**
 * Wires a control to its hint and error text: the ids for `aria-describedby`, and `aria-invalid`
 * while there is an error (WCAG 1.3.1, 3.3.1, 4.1.2).
 */
export function useFieldIds(id: string | undefined, { hint, error }: FieldMessages) {
  const generated = useId();
  const controlId = id ?? generated;
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;
  const hasHint = present(hint);
  const hasError = present(error);
  const describedBy = [hasHint ? hintId : '', hasError ? errorId : ''].filter(Boolean).join(' ');
  return {
    controlId,
    hintId,
    errorId,
    hasHint,
    hasError,
    /** Attributes for the control itself. */
    control: {
      id: controlId,
      'aria-describedby': describedBy === '' ? undefined : describedBy,
      'aria-invalid': hasError ? (true as const) : undefined,
    },
  };
}

export function FieldHint({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="field__hint">
      {children}
    </p>
  );
}

/** The error is not only red: it has an icon and a hidden "Error:" for screen readers. */
export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  const t = useT();
  return (
    <p id={id} className="field__error">
      <ErrorIcon />
      <span>
        <VisuallyHidden>{t('common.error')}: </VisuallyHidden>
        {children}
      </span>
    </p>
  );
}

export function RequiredMark() {
  return (
    <span className="field__required" aria-hidden="true">
      {' '}
      *
    </span>
  );
}

export interface FieldProps extends FieldMessages {
  label: ReactNode;
  required?: boolean | undefined;
  id?: string | undefined;
  /** Renders the control with the attributes it must carry. */
  children: (control: ReturnType<typeof useFieldIds>['control'] & { required?: true }) => ReactNode;
}

/** Label, hint, control and error of one form field. TextField, TextArea and Select use it. */
export function Field({ label, hint, error, required, id, children }: FieldProps) {
  const ids = useFieldIds(id, { hint, error });
  return (
    <div className="field">
      <label className="field__label" htmlFor={ids.controlId}>
        {label}
        {required === true ? <RequiredMark /> : null}
      </label>
      {ids.hasHint ? <FieldHint id={ids.hintId}>{hint}</FieldHint> : null}
      {children({ ...ids.control, ...(required === true ? { required: true as const } : {}) })}
      {ids.hasError ? <FieldError id={ids.errorId}>{error}</FieldError> : null}
    </div>
  );
}
