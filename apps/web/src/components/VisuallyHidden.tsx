import type { ComponentPropsWithoutRef, ElementType } from 'react';

type VisuallyHiddenProps<E extends ElementType> = { as?: E } & Omit<
  ComponentPropsWithoutRef<E>,
  'as' | 'className'
>;

/** Text for screen readers only. Not shown, but read and found by assistive technology. */
export function VisuallyHidden<E extends ElementType = 'span'>({
  as,
  ...props
}: VisuallyHiddenProps<E>) {
  const Component: ElementType = as ?? 'span';
  return <Component className="visually-hidden" {...props} />;
}
