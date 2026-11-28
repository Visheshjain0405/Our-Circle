import React, { useState } from 'react';
import { View, TextInput, Text } from 'react-native';
import { colors } from '../theme/tokens';

/**
 * Input - Form text input component with label, helper, and error states
 */
export default function Input({
  label,
  placeholder,
  value,
  onChangeText,
  error,
  helperText,
  disabled = false,
  leftIcon,
  rightIcon,
  className = '',
  inputClassName = '',
  style,
  onFocus,
  onBlur,
  ...props
}) {
  const [isFocused, setIsFocused] = useState(false);

  const handleFocus = (e) => {
    setIsFocused(true);
    if (onFocus) onFocus(e);
  };

  const handleBlur = (e) => {
    setIsFocused(false);
    if (onBlur) onBlur(e);
  };

  // Determine border color based on state using theme tokens
  let borderColor = colors.border.DEFAULT;
  if (error) {
    borderColor = colors.status.error;
  } else if (isFocused) {
    borderColor = colors.primary.DEFAULT;
  }

  const containerClasses = [
    'flex-row items-center bg-surface border rounded-xl px-3.5 py-3',
    disabled ? 'bg-background opacity-60' : '',
    inputClassName,
  ].filter(Boolean).join(' ');

  return (
    <View className={`w-full ${className}`}>
      {label ? (
        <Text className="text-sm font-semibold text-text-secondary mb-1.5">
          {label}
        </Text>
      ) : null}

      <View
        className={containerClasses}
        style={[{ borderColor, borderWidth: isFocused ? 1.5 : 1 }, style]}
      >
        {leftIcon ? <View className="mr-2.5">{leftIcon}</View> : null}

        <TextInput
          className="flex-1 text-base text-text-primary p-0"
          placeholder={placeholder}
          placeholderTextColor={colors.text.muted}
          value={value}
          onChangeText={onChangeText}
          editable={!disabled}
          onFocus={handleFocus}
          onBlur={handleBlur}
          {...props}
        />

        {rightIcon ? <View className="ml-2.5">{rightIcon}</View> : null}
      </View>

      {error ? (
        <Text className="text-xs font-medium text-status-error mt-1 ml-0.5">
          {error}
        </Text>
      ) : helperText ? (
        <Text className="text-xs text-text-muted mt-1 ml-0.5">
          {helperText}
        </Text>
      ) : null}
    </View>
  );
}
