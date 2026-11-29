/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        circle: {
          primary: '#6655D9',
          'primary-dark': '#5544C8',
          'primary-light': '#F0EDFD',
          secondary: '#F47B83',
          'secondary-light': '#FEECEE',
          yellow: '#F6B94A',
          'yellow-light': '#FEF7EB',
          green: '#55BFA5',
          'green-light': '#EBF8F5',
          background: '#F4F1FA',
          surface: '#FFFFFF',
          'text-primary': '#24213A',
          'text-secondary': '#77748A',
          'border-subtle': '#E7E4F0',
        },
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'Helvetica',
          'Arial',
          'sans-serif',
        ],
      },
      padding: {
        'safe-top': 'env(safe-area-inset-top, 0px)',
        'safe-bottom': 'env(safe-area-inset-bottom, 0px)',
      },
      boxShadow: {
        'soft': '0 4px 20px -2px rgba(102, 85, 217, 0.08), 0 2px 6px -1px rgba(0, 0, 0, 0.04)',
        'card': '0 2px 12px rgba(36, 33, 58, 0.04)',
        'nav': '0 -2px 10px rgba(36, 33, 58, 0.03)',
      },
    },
  },
  plugins: [],
};
