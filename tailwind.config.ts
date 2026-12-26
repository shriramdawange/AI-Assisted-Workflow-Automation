import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        ink: '#17233c',
        brand: {
          50: '#f1f5ff',
          100: '#e0e7ff',
          500: '#6366f1',
          600: '#4f46e5',
          700: '#4338ca',
        },
      },
      boxShadow: {
        soft: '0 10px 35px rgba(23, 35, 60, 0.07)',
        card: '0 2px 10px rgba(23, 35, 60, 0.04)',
      },
    },
  },
  plugins: [],
};

export default config;
