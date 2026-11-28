const { colors, spacing, borderRadius } = require('./src/theme/tokens');

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './app/**/*.{js,jsx}',
    './src/**/*.{js,jsx}',
  ],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        ...colors,
        'accent-yellow': colors.accent.yellow,
        'accent-green': colors.accent.green,
        'accent-yellow-subtle': colors.accent['yellow-subtle'],
        'accent-green-subtle': colors.accent['green-subtle'],
        'primary-subtle': colors.primary.subtle,
        'secondary-subtle': colors.secondary.subtle,
        'text-primary': colors.text.primary,
        'text-secondary': colors.text.secondary,
        'text-muted': colors.text.muted,
      },
      spacing,
      borderRadius,
    },
  },
  plugins: [],
};
