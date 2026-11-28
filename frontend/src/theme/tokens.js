/**
 * Our Circle Design System Tokens
 * Centralized theme tokens for colors, typography, spacing, border radii, and shadows.
 */

const colors = {
  primary: {
    DEFAULT: '#6655D9',
    light: '#7F70E6',
    dark: '#5243BA',
    subtle: '#EEECFB',
  },
  secondary: {
    DEFAULT: '#F47B83',
    light: '#F89CA2',
    dark: '#E0626B',
    subtle: '#FDEFF0',
  },
  accent: {
    yellow: '#F6B94A',
    green: '#55BFA5',
    'yellow-subtle': '#FEF7EA',
    'green-subtle': '#EEF9F6',
  },
  background: {
    DEFAULT: '#F4F1FA',
    alt: '#ECE7F5',
  },
  surface: {
    DEFAULT: '#FFFFFF',
    elevated: '#FFFFFF',
    subtle: '#F9F8FD',
  },
  text: {
    primary: '#24213A',
    secondary: '#77748A',
    muted: '#A5A2B8',
    inverse: '#FFFFFF',
  },
  border: {
    DEFAULT: '#E9E5F0',
    light: '#F2EFF7',
    focus: '#6655D9',
  },
  status: {
    success: '#55BFA5',
    warning: '#F6B94A',
    error: '#F47B83',
    info: '#6655D9',
  },
};

const typography = {
  fontSizes: {
    xs: 12,
    sm: 14,
    base: 16,
    lg: 18,
    xl: 20,
    '2xl': 24,
    '3xl': 30,
    '4xl': 36,
  },
  fontWeights: {
    normal: '400',
    medium: '500',
    semibold: '600',
    bold: '700',
  },
  lineHeights: {
    tight: 1.2,
    normal: 1.4,
    relaxed: 1.6,
  },
};

const spacing = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  7: 28,
  8: 32,
  10: 40,
  12: 48,
  16: 64,
};

const borderRadius = {
  none: 0,
  sm: 6,
  DEFAULT: 10,
  md: 12,
  lg: 16,
  xl: 20,
  '2xl': 28,
  full: 9999,
};

const shadows = {
  sm: {
    shadowColor: '#24213A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  card: {
    shadowColor: '#24213A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 3,
  },
  lg: {
    shadowColor: '#24213A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 20,
    elevation: 6,
  },
  colored: {
    shadowColor: '#6655D9',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 14,
    elevation: 5,
  },
};

module.exports = {
  colors,
  typography,
  spacing,
  borderRadius,
  shadows,
};
