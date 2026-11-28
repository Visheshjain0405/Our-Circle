import React from 'react';
import { TouchableOpacity, Text, ActivityIndicator, View } from 'react-native';
import { colors } from '../theme/tokens';

const variantClasses = {
  primary: 'bg-primary border-primary active:opacity-90',
  secondary: 'bg-secondary border-secondary active:opacity-90',
  outline: 'bg-transparent border-2 border-primary active:bg-primary-subtle',
  outlineSecondary: 'bg-transparent border-2 border-secondary active:bg-secondary-subtle',
  ghost: 'bg-transparent border-transparent active:bg-surface-subtle',
  accent: 'bg-accent-green border-accent-green active:opacity-90',
  accentYellow: 'bg-accent-yellow border-accent-yellow active:opacity-90',
  subtle: 'bg-primary-subtle border-transparent active:opacity-80',
};

const textVariantClasses = {
  primary: 'text-white font-semibold',
  secondary: 'text-white font-semibold',
  outline: 'text-primary font-semibold',
  outlineSecondary: 'text-secondary font-semibold',
  ghost: 'text-text-primary font-medium',
  accent: 'text-white font-semibold',
  accentYellow: 'text-text-primary font-semibold',
  subtle: 'text-primary font-semibold',
};

const sizeClasses = {
  sm: 'py-2 px-3 rounded-lg',
  md: 'py-3.5 px-5 rounded-xl',
  lg: 'py-4 px-6 rounded-2xl',
};

const textSizeClasses = {
  sm: 'text-xs',
  md: 'text-base',
  lg: 'text-lg',
};

const spinnerColors = {
  primary: '#FFFFFF',
  secondary: '#FFFFFF',
  outline: colors.primary.DEFAULT,
  outlineSecondary: colors.secondary.DEFAULT,
  ghost: colors.text.primary,
  accent: '#FFFFFF',
  accentYellow: colors.text.primary,
  subtle: colors.primary.DEFAULT,
};

/**
 * Button - Core interactive button component
 *
 * @param {'primary'|'secondary'|'outline'|'outlineSecondary'|'ghost'|'accent'|'accentYellow'|'subtle'} variant
 * @param {'sm'|'md'|'lg'} size
 * @param {boolean} disabled
 * @param {boolean} loading
 * @param {string} title
 * @param {React.ReactNode} leftIcon
 * @param {React.ReactNode} rightIcon
 */
export default function Button({
  title,
  children,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  onPress,
  leftIcon,
  rightIcon,
  className = '',
  textClassName = '',
  style,
  ...props
}) {
  const isInteractive = !disabled && !loading;

  const containerClasses = [
    'flex-row items-center justify-center border',
    sizeClasses[size] || sizeClasses.md,
    variantClasses[variant] || variantClasses.primary,
    disabled ? 'opacity-50' : '',
    className,
  ].filter(Boolean).join(' ');

  const textClasses = [
    textSizeClasses[size] || textSizeClasses.md,
    textVariantClasses[variant] || textVariantClasses.primary,
    textClassName,
  ].filter(Boolean).join(' ');

  const spinnerColor = spinnerColors[variant] || '#FFFFFF';

  return (
    <TouchableOpacity
      className={containerClasses}
      style={style}
      disabled={!isInteractive}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityState={{ disabled: !isInteractive, busy: loading }}
      {...props}
    >
      {loading ? (
        <View className="flex-row items-center justify-center py-0.5">
          <ActivityIndicator size="small" color={spinnerColor} />
          {title ? (
            <Text className={`ml-2 ${textClasses}`}>Loading...</Text>
          ) : null}
        </View>
      ) : (
        <View className="flex-row items-center justify-center">
          {leftIcon ? <View className="mr-2">{leftIcon}</View> : null}
          {title ? (
            <Text className={textClasses}>{title}</Text>
          ) : (
            children
          )}
          {rightIcon ? <View className="ml-2">{rightIcon}</View> : null}
        </View>
      )}
    </TouchableOpacity>
  );
}
