/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#0b1c42',
          900: '#102957',
          800: '#18396d',
        },
        accent: '#e6ab4e',
      },
      boxShadow: {
        soft: '0 12px 40px rgba(20, 45, 86, 0.08)',
      },
    },
  },
  plugins: [],
};
