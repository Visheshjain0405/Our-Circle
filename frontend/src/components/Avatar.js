import React from 'react';
import { View, Text, Image } from 'react-native';
import { colors } from '../theme/tokens';

const sizeMap = {
  xs: { box: 'w-6 h-6', text: 'text-[10px]', badge: 'w-2 h-2', radius: 'rounded-full' },
  sm: { box: 'w-8 h-8', text: 'text-xs', badge: 'w-2.5 h-2.5', radius: 'rounded-full' },
  md: { box: 'w-12 h-12', text: 'text-base', badge: 'w-3.5 h-3.5', radius: 'rounded-full' },
  lg: { box: 'w-16 h-16', text: 'text-xl', badge: 'w-4 h-4', radius: 'rounded-full' },
  xl: { box: 'w-20 h-20', text: 'text-2xl', badge: 'w-5 h-5', radius: 'rounded-full' },
};

const badgeColorMap = {
  green: 'bg-accent-green',
  yellow: 'bg-accent-yellow',
  secondary: 'bg-secondary',
  primary: 'bg-primary',
  offline: 'bg-text-muted',
};

// Deterministic pastel palette for friend avatars
const fallbackBgColors = [
  colors.primary.DEFAULT,
  colors.secondary.DEFAULT,
  colors.accent.green,
  colors.accent.yellow,
];

function getInitials(name) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getBgColor(name) {
  if (!name) return fallbackBgColors[0];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % fallbackBgColors.length;
  return fallbackBgColors[index];
}

/**
 * Avatar - Profile avatar component for friends
 *
 * @param {string} name
 * @param {object|string} source
 * @param {'xs'|'sm'|'md'|'lg'|'xl'} size
 * @param {boolean} showBadge
 * @param {'green'|'yellow'|'secondary'|'primary'|'offline'} badgeColor
 * @param {'circle'|'rounded'} variant
 */
export default function Avatar({
  name,
  source,
  size = 'md',
  showBadge = false,
  badgeColor = 'green',
  variant = 'circle',
  backgroundColor,
  className = '',
  style,
}) {
  const currentSize = sizeMap[size] || sizeMap.md;
  const radiusClass = variant === 'rounded' ? 'rounded-2xl' : 'rounded-full';
  const resolvedBgColor = backgroundColor || getBgColor(name);

  return (
    <View className={`relative ${currentSize.box} ${className}`} style={style}>
      {source ? (
        <Image
          source={typeof source === 'string' ? { uri: source } : source}
          className={`${currentSize.box} ${radiusClass}`}
          resizeMode="cover"
        />
      ) : (
        <View
          className={`${currentSize.box} ${radiusClass} items-center justify-center`}
          style={{ backgroundColor: resolvedBgColor }}
        >
          <Text className={`${currentSize.text} font-bold text-white`}>
            {getInitials(name)}
          </Text>
        </View>
      )}

      {showBadge ? (
        <View
          className={`absolute bottom-0 right-0 ${currentSize.badge} rounded-full border-2 border-white ${
            badgeColorMap[badgeColor] || badgeColorMap.green
          }`}
        />
      ) : null}
    </View>
  );
}
