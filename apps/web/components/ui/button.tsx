import { cloneElement, isValidElement, type ButtonHTMLAttributes, type ReactElement } from 'react';

import { cn } from '@/lib/styles';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

const variants: Record<Variant, string> = {
  primary:
    'bg-primary text-on-primary shadow-[0_10px_18px_-12px_color-mix(in_srgb,var(--primary)_80%,transparent)] hover:bg-primary-hover',
  secondary: 'border border-border bg-surface text-foreground hover:border-primary/25 hover:bg-primary-soft',
  danger:
    'bg-danger-solid text-white shadow-[0_10px_18px_-12px_color-mix(in_srgb,var(--danger-solid)_80%,transparent)] hover:bg-danger-solid-hover',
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
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 py-2 text-sm font-semibold tracking-[-0.01em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-55',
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
