import { cloneElement, isValidElement, type ButtonHTMLAttributes, type ReactElement } from 'react';

import { cn } from '@/lib/styles';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

const variants: Record<Variant, string> = {
  primary: 'bg-primary text-on-primary shadow-card hover:bg-primary-hover',
  secondary: 'border border-border bg-surface text-foreground shadow-card hover:bg-surface-subtle',
  danger: 'bg-danger-solid text-white hover:bg-danger-solid-hover',
  ghost: 'text-muted hover:bg-primary-soft hover:text-primary',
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
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold motion-safe:hover:-translate-y-px motion-safe:active:translate-y-0 motion-safe:active:scale-[0.985] disabled:cursor-not-allowed disabled:transform-none disabled:opacity-55',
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
