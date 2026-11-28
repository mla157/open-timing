import type { Ref, TextareaHTMLAttributes } from 'react';
import type { ControlProps, ManagedAttributes } from './control-props';
import { Field } from './Field';

export interface TextAreaProps
  extends ControlProps, Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, ManagedAttributes> {
  ref?: Ref<HTMLTextAreaElement>;
}

export function TextArea({
  label,
  hint,
  error,
  required,
  id,
  ref,
  ...textareaProps
}: TextAreaProps) {
  return (
    <Field label={label} hint={hint} error={error} required={required} id={id}>
      {(control) => (
        <textarea ref={ref} className="field__control" {...textareaProps} {...control} />
      )}
    </Field>
  );
}
