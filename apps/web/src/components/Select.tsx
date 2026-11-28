import type { Ref, SelectHTMLAttributes } from 'react';
import type { ControlProps, ManagedAttributes } from './control-props';
import { Field } from './Field';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps
  extends
    ControlProps,
    Omit<SelectHTMLAttributes<HTMLSelectElement>, ManagedAttributes | 'children'> {
  options: readonly SelectOption[];
  /** Text of an empty first option such as "Please choose". Without it there is none. */
  placeholder?: string;
  ref?: Ref<HTMLSelectElement>;
}

export function Select({
  label,
  hint,
  error,
  required,
  id,
  options,
  placeholder,
  ref,
  ...selectProps
}: SelectProps) {
  return (
    <Field label={label} hint={hint} error={error} required={required} id={id}>
      {(control) => (
        <select ref={ref} className="field__control" {...selectProps} {...control}>
          {placeholder === undefined ? null : <option value="">{placeholder}</option>}
          {options.map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}
