import React from 'react';
import { Loader2 } from 'lucide-react';

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  disabled = false,
  className = '',
  icon: Icon,
  type = 'button',
  onClick,
  ...props
}) {
  const baseClasses =
    'relative inline-flex items-center justify-center font-medium rounded-xl transition-all duration-150 active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none select-none';

  const variants = {
    primary:
      'bg-circle-primary text-white hover:bg-circle-primary-dark shadow-sm shadow-circle-primary/20 hover:shadow-circle-primary/30',
    secondary:
      'bg-circle-primary-light text-circle-primary hover:bg-circle-primary/15 font-semibold',
    accent:
      'bg-circle-secondary text-white hover:opacity-90 shadow-sm shadow-circle-secondary/20',
    outline:
      'border border-circle-border-subtle bg-white text-circle-text-primary hover:bg-circle-background',
    ghost:
      'text-circle-text-secondary hover:text-circle-text-primary hover:bg-black/5',
    danger:
      'bg-red-50 text-red-600 hover:bg-red-100 border border-red-200',
  };

  const sizes = {
    sm: 'h-9 px-3 text-xs gap-1.5',
    md: 'h-11 px-4 text-sm gap-2',
    lg: 'h-13 px-6 text-base gap-2.5 font-semibold',
    icon: 'w-10 h-10 p-0',
  };

  return (
    <button
      type={type}
      disabled={disabled || isLoading}
      onClick={onClick}
      className={`${baseClasses} ${variants[variant] || variants.primary} ${sizes[size] || sizes.md} ${className}`}
      {...props}
    >
      {isLoading ? (
        <Loader2 className="w-4 h-4 animate-spin text-current" />
      ) : (
        <>
          {Icon && <Icon className="w-4 h-4 shrink-0" />}
          {children}
        </>
      )}
    </button>
  );
}
