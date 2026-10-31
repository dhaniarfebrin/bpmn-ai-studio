/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      // Studio Float tokens (src/index.css): the same values as CSS variables, for utility classes.
      colors: {
        canvas: 'var(--canvas)',
        surface: 'var(--surface)',
        'surface-2': 'var(--surface-2)',
        'surface-3': 'var(--surface-3)',
        hair: 'var(--hair)',
        'hair-2': 'var(--hair-2)',
        slate: {
          50: '#f8fafc',
          100: '#f1f5f9',
          200: '#e2e8f0',
          300: '#cbd5e1',
          400: '#94a3b8',
          500: '#64748b',
          600: '#475569',
          700: '#334155',
          800: '#1e293b',
          900: '#0f172a',
        },
        indigo: {
          50: '#eef2ff',
          100: '#e0e7ff',
          200: '#c7d2fe',
          300: '#a5b4fc',
          400: '#818cf8',
          500: '#6366f1',
          600: '#4f46e5',
          700: '#4338ca',
          800: '#3730a3',
          900: '#312e81',
        },
      },
      boxShadow: {
        pill: 'var(--sh-pill)',
        card: 'var(--sh-card)',
        pop: 'var(--sh-pop)',
      },
      borderRadius: {
        card: 'var(--r-card)',
        nested: 'var(--r-nested)',
        ctl: 'var(--r-ctl)',
      },
      transitionTimingFunction: {
        float: 'var(--ease)',
      },
      transitionDuration: {
        card: '200ms',
      },
    },
  },
  plugins: [],
}
