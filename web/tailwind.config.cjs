/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./web/index.html', './web/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#0B0B0C',
        charcoal: '#141416',
        graphite: '#1D1D20',
        champagne: '#C8A96A',
        'champagne-soft': '#E4D2A8',
        cream: '#FAF7F2',
        sand: '#F2ECE1',
        muted: '#8C8579',
        hairline: '#E7E1D6',
        success: '#2F7D5A',
        danger: '#B4443A',
      },
      fontFamily: {
        display: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      borderRadius: { xl: '0.9rem', '2xl': '1.25rem', '3xl': '1.75rem' },
      boxShadow: {
        soft: '0 1px 2px rgba(11,11,12,0.04), 0 12px 32px -12px rgba(11,11,12,0.12)',
        lift: '0 2px 4px rgba(11,11,12,0.05), 0 24px 48px -24px rgba(11,11,12,0.25)',
        card: '0 1px 0 rgba(11,11,12,0.03), 0 18px 40px -28px rgba(11,11,12,0.35)',
      },
      letterSpacing: { brand: '0.22em' },
      keyframes: {
        rise: { '0%': { opacity: '0', transform: 'translateY(10px)' }, '100%': { opacity: '1', transform: 'translateY(0)' } },
        fade: { '0%': { opacity: '0' }, '100%': { opacity: '1' } },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
      },
      animation: { rise: 'rise .5s cubic-bezier(.22,.8,.3,1) both', fade: 'fade .3s ease both' },
    },
  },
  plugins: [],
};
