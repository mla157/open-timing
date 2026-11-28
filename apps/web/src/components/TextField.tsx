import type { InputHTMLAttributes, Ref } from 'react';
import type { ControlProps, ManagedAttributes } from './control-props';
import { Field } from './Field';

export interface TextFieldProps
  extends ControlProps, Omit<InputHTMLAttributes<HTMLInputElement>, ManagedAttributes> {
  ref?: Ref<HTMLInputElement>;
}

/** A single-line input with label, hint and error wired up for assistive technology. */
export function TextField({
  label,
  hint,
  error,
  required,
  id,
  ref,
  type = 'text',
  ...inputProps
}: TextFieldProps) {
  return (
    <Field label={label} hint={hint} error={error} required={required} id={id}>
      {(control) => (
        <input ref={ref} type={type} className="field__control" {...inputProps} {...control} />
      )}
    </Field>
  );
}
