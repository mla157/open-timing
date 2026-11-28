import type { ReactNode } from 'react';

/** Props every form control takes besides the attributes of its HTML element. */
export interface ControlProps {
  label: ReactNode;
  /** Help text that is read together with the control. */
  hint?: ReactNode;
  /** The problem with the entry; sets `aria-invalid` and is read with the control. */
  error?: string | undefined;
  required?: boolean | undefined;
  id?: string | undefined;
}

/** Attributes the components set themselves, so callers cannot override them. */
export type ManagedAttributes = 'id' | 'required' | 'aria-describedby' | 'aria-invalid';
