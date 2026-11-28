import React from 'react';
import { View, TouchableOpacity } from 'react-native';

const variantClasses = {
  elevated: 'bg-surface border border-border/80 shadow-sm',
  outlined: 'bg-surface border-2 border-border',
  flat: 'bg-surface-subtle border border-transparent',
  primary: 'bg-primary-subtle border border-primary/20',
  secondary: 'bg-secondary-subtle border border-secondary/20',
  yellow: 'bg-accent-yellow-subtle border border-accent-yellow/20',
  green: 'bg-accent-green-subtle border border-accent-green/20',
};

const paddingClasses = {
  none: 'p-0',
  sm: 'p-3',
  md: 'p-4',
  lg: 'p-6',
};

/**
 * Card - Container component for grouping content
 *
 * @param {'elevated'|'outlined'|'flat'|'primary'|'secondary'|'yellow'|'green'} variant
 * @param {'none'|'sm'|'md'|'lg'} padding
 * @param {Function} onPress
 */
export default function Card({
  children,
  variant = 'elevated',
  padding = 'md',
  onPress,
  className = '',
  style,
  ...props
}) {
  const combinedClasses = [
    'rounded-2xl',
    variantClasses[variant] || variantClasses.elevated,
    paddingClasses[padding] || paddingClasses.md,
    className,
  ].filter(Boolean).join(' ');

  if (onPress) {
    return (
      <TouchableOpacity
        className={combinedClasses}
        style={style}
        onPress={onPress}
        activeOpacity={0.85}
        {...props}
      >
        {children}
      </TouchableOpacity>
    );
  }

  return (
    <View className={combinedClasses} style={style} {...props}>
      {children}
    </View>
  );
}
