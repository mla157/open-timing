import type { InputHTMLAttributes, Ref } from 'react';
import type { ControlProps, ManagedAttributes } from './control-props';
import { FieldError, FieldHint, RequiredMark, useFieldIds } from './Field';

export interface CheckboxProps
  extends ControlProps, Omit<InputHTMLAttributes<HTMLInputElement>, ManagedAttributes | 'type'> {
  ref?: Ref<HTMLInputElement>;
}

/** A single checkbox. `label` is the text next to it; the whole row is the click target. */
export function Checkbox({ label, hint, error, required, id, ref, ...inputProps }: CheckboxProps) {
  const ids = useFieldIds(id, { hint, error });
  return (
    <div className="checkbox">
      <div className="checkbox__row">
        <input
          ref={ref}
          type="checkbox"
          className="checkbox__input"
          required={required}
          {...inputProps}
          {...ids.control}
        />
        <label className="checkbox__label" htmlFor={ids.controlId}>
          <span>
            {label}
            {required === true ? <RequiredMark /> : null}
          </span>
        </label>
      </div>
      {ids.hasHint ? <FieldHint id={ids.hintId}>{hint}</FieldHint> : null}
      {ids.hasError ? <FieldError id={ids.errorId}>{error}</FieldError> : null}
    </div>
  );
}
