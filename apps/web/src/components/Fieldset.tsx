import type { ReactNode } from 'react';
import { FieldError, FieldHint, useFieldIds } from './Field';

export interface FieldsetProps {
  legend: ReactNode;
  hint?: ReactNode;
  error?: string | undefined;
  id?: string | undefined;
  children: ReactNode;
}

/** Groups related controls (for example the roles of a user) under a common legend. */
export function Fieldset({ legend, hint, error, id, children }: FieldsetProps) {
  const ids = useFieldIds(id, { hint, error });
  return (
    <fieldset
      className="fieldset"
      id={ids.controlId}
      aria-describedby={ids.control['aria-describedby']}
    >
      <legend className="fieldset__legend">{legend}</legend>
      {ids.hasHint ? <FieldHint id={ids.hintId}>{hint}</FieldHint> : null}
      {children}
      {ids.hasError ? <FieldError id={ids.errorId}>{error}</FieldError> : null}
    </fieldset>
  );
}
