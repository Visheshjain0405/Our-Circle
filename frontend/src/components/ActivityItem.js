import React from 'react';
import { View, TouchableOpacity } from 'react-native';
import AppText from './AppText';
import Avatar from './Avatar';

/**
 * ActivityItem - Reusable row item for recent circle activity
 *
 * @param {string} actor
 * @param {string} action
 * @param {string} target
 * @param {string} time
 * @param {React.ReactNode} icon
 * @param {Function} onPress
 * @param {boolean} isLast
 */
export default function ActivityItem({
  actor,
  action,
  target,
  time,
  icon,
  onPress,
  isLast = false,
  className = '',
}) {
  const content = (
    <View
      className={`flex-row items-center justify-between py-3.5 ${
        !isLast ? 'border-b border-border/50' : ''
      } ${className}`}
    >
      <View className="flex-row items-center flex-1 pr-2">
        <View className="relative">
          <Avatar name={actor} size="md" />
          {icon ? (
            <View className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-surface border border-border items-center justify-center">
              {icon}
            </View>
          ) : null}
        </View>

        <View className="ml-3 flex-1">
          <View className="flex-row flex-wrap items-center">
            <AppText variant="bodyMedium" className="font-semibold text-text-primary text-sm">
              {actor}{' '}
            </AppText>
            <AppText variant="caption" className="text-text-secondary text-sm">
              {action}
            </AppText>
          </View>
          {target ? (
            <AppText variant="caption" className="text-primary font-medium text-xs mt-0.5" numberOfLines={1}>
              {target}
            </AppText>
          ) : null}
        </View>
      </View>

      <AppText variant="caption" className="text-[11px] text-text-muted">
        {time}
      </AppText>
    </View>
  );

  if (onPress) {
    return (
      <TouchableOpacity onPress={onPress} activeOpacity={0.7}>
        {content}
      </TouchableOpacity>
    );
  }

  return content;
}
