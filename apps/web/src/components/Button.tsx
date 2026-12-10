import type { ButtonHTMLAttributes, Ref } from 'react';
import { Link, type LinkProps } from 'react-router';
import './button.css';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'danger-outline';

const classes = (variant: ButtonVariant, extra?: string): string =>
  ['button', `button--${variant}`, extra].filter(Boolean).join(' ');

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  ref?: Ref<HTMLButtonElement>;
}

/**
 * A button of at least 44 x 44 CSS pixels (Req 6.2). `type` defaults to `button`, so a button in
 * a form only submits when it says so.
 */
export function Button({ variant = 'primary', type = 'button', className, ...props }: ButtonProps) {
  return <button type={type} className={classes(variant, className)} {...props} />;
}

export interface LinkButtonProps extends LinkProps {
  variant?: ButtonVariant;
}

/** A link to another page that looks like a button. */
export function LinkButton({ variant = 'primary', className, ...props }: LinkButtonProps) {
  return <Link className={classes(variant, className)} {...props} />;
}
