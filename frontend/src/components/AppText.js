import React from 'react';
import { Text } from 'react-native';

const variantClasses = {
  h1: 'text-3xl font-bold text-text-primary',
  h2: 'text-2xl font-bold text-text-primary',
  h3: 'text-xl font-semibold text-text-primary',
  h4: 'text-lg font-semibold text-text-primary',
  body: 'text-base font-normal text-text-primary',
  bodyMedium: 'text-base font-medium text-text-primary',
  bodySecondary: 'text-base font-normal text-text-secondary',
  label: 'text-sm font-semibold text-text-secondary',
  caption: 'text-xs font-normal text-text-secondary',
  subheading: 'text-xs font-bold uppercase tracking-wider text-text-muted',
};

const colorClasses = {
  primary: 'text-text-primary',
  secondary: 'text-text-secondary',
  muted: 'text-text-muted',
  brand: 'text-primary',
  secondaryBrand: 'text-secondary',
  yellow: 'text-accent-yellow',
  green: 'text-accent-green',
  inverse: 'text-white',
  error: 'text-status-error',
};

/**
 * AppText - Typography component for Our Circle
 *
 * @param {'h1'|'h2'|'h3'|'h4'|'body'|'bodyMedium'|'bodySecondary'|'label'|'caption'|'subheading'} variant
 * @param {'primary'|'secondary'|'muted'|'brand'|'secondaryBrand'|'yellow'|'green'|'inverse'|'error'} color
 */
export default function AppText({
  variant = 'body',
  color,
  className = '',
  style,
  children,
  ...props
}) {
  const variantClass = variantClasses[variant] || variantClasses.body;
  const colorClass = color ? colorClasses[color] || '' : '';

  return (
    <Text
      className={`${variantClass} ${colorClass} ${className}`.trim()}
      style={style}
      {...props}
    >
      {children}
    </Text>
  );
}
