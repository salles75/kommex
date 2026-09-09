import { cloneElement, isValidElement, type ButtonHTMLAttributes, type ReactElement } from 'react';

import { cn } from '@/lib/styles';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

const variants: Record<Variant, string> = {
  primary: 'bg-primary text-white hover:bg-primary-hover',
  secondary: 'border border-border bg-surface text-foreground hover:bg-surface-subtle',
  danger: 'bg-danger text-white hover:opacity-90',
  ghost: 'text-muted hover:bg-surface-subtle hover:text-foreground',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  asChild?: boolean;
}

export function Button({
  className,
  variant = 'primary',
  asChild,
  children,
  type = 'button',
  ...props
}: ButtonProps): React.ReactNode {
  const classes = cn(
    'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55',
    variants[variant],
    className,
  );

  if (asChild && isValidElement(children)) {
    const child = children as ReactElement<{ className?: string }>;
    return cloneElement(child, {
      className: cn(classes, child.props.className),
    });
  }

  return (
    <button className={classes} type={type} {...props}>
      {children}
    </button>
  );
}
