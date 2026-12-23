import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace'],
      },
      colors: {
        night: {
          950: '#06070c',
          900: '#0b0d17',
          850: '#101321',
          800: '#15192b',
          700: '#1e243d',
        },
        accent: {
          amber: '#f59e0b',
          glow: '#ff8a00',
          violet: '#8b5cf6',
          cyan: '#06b6d4',
          rose: '#f43f5e',
        },
      },
      animation: {
        'pulse-slow': 'pulse 3.5s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'eq-1': 'eqBar 0.85s ease-in-out infinite alternate',
        'eq-2': 'eqBar 0.65s ease-in-out 0.15s infinite alternate',
        'eq-3': 'eqBar 0.95s ease-in-out 0.3s infinite alternate',
        'eq-4': 'eqBar 0.72s ease-in-out 0.1s infinite alternate',
        'float-slow': 'floatSlow 8s ease-in-out infinite',
      },
      keyframes: {
        eqBar: {
          '0%': { transform: 'scaleY(0.25)' },
          '100%': { transform: 'scaleY(1)' },
        },
        floatSlow: {
          '0%, 100%': { transform: 'translateY(0px) scale(1)' },
          '50%': { transform: 'translateY(-14px) scale(1.03)' },
        },
      },
      boxShadow: {
        glow: '0 0 40px -8px rgba(245, 158, 11, 0.35)',
        'glow-violet': '0 0 40px -8px rgba(139, 92, 246, 0.35)',
        glass: '0 8px 32px rgba(0, 0, 0, 0.45)',
      },
    },
  },
  plugins: [],
};

export default config;
