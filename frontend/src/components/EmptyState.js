import React from 'react';
import { View } from 'react-native';
import AppText from './AppText';
import Button from './Button';

/**
 * EmptyState - Reusable component for screens with no items or data
 *
 * @param {React.ReactNode} icon
 * @param {string} title
 * @param {string} description
 * @param {string} actionTitle
 * @param {Function} onAction
 * @param {string} className
 */
export default function EmptyState({
  icon,
  title = 'No items yet',
  description = 'Everything is calm and clear right now.',
  actionTitle,
  onAction,
  className = '',
}) {
  return (
    <View className={`items-center justify-center p-8 bg-surface rounded-2xl border border-border/80 ${className}`}>
      {icon ? (
        <View className="w-14 h-14 rounded-2xl bg-primary-subtle items-center justify-center mb-4 border border-primary/10">
          {icon}
        </View>
      ) : null}

      <AppText variant="h3" className="text-center text-text-primary mb-1.5">
        {title}
      </AppText>

      <AppText variant="caption" className="text-center text-text-secondary leading-5 mb-5 px-4 text-sm">
        {description}
      </AppText>

      {actionTitle && onAction ? (
        <Button
          title={actionTitle}
          variant="primary"
          size="md"
          onPress={onAction}
        />
      ) : null}
    </View>
  );
}
