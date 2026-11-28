import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';

/**
 * SectionHeader - Header for content sections
 *
 * @param {string} title
 * @param {string} subtitle
 * @param {string} actionText
 * @param {Function} onActionPress
 * @param {React.ReactNode} icon
 */
export default function SectionHeader({
  title,
  subtitle,
  actionText,
  onActionPress,
  icon,
  className = '',
  style,
}) {
  return (
    <View
      className={`flex-row items-center justify-between mb-3 mt-5 ${className}`}
      style={style}
    >
      <View className="flex-row items-center flex-1 pr-2">
        {icon ? <View className="mr-2">{icon}</View> : null}
        <View className="flex-1">
          <Text className="text-lg font-bold text-text-primary">
            {title}
          </Text>
          {subtitle ? (
            <Text className="text-xs text-text-secondary mt-0.5">
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>

      {actionText && onActionPress ? (
        <TouchableOpacity
          onPress={onActionPress}
          activeOpacity={0.7}
          className="py-1 px-2.5 rounded-lg bg-surface-subtle"
        >
          <Text className="text-xs font-semibold text-primary">
            {actionText}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
