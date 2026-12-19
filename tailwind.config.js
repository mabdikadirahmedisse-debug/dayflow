export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: { extend: {
    colors: {
      ink: { 950:'rgb(var(--c-950) / <alpha-value>)', 900:'rgb(var(--c-900) / <alpha-value>)', 800:'rgb(var(--c-800) / <alpha-value>)', 700:'rgb(var(--c-700) / <alpha-value>)', 600:'rgb(var(--c-600) / <alpha-value>)', 500:'rgb(var(--c-500) / <alpha-value>)', 400:'rgb(var(--c-400) / <alpha-value>)', 300:'rgb(var(--c-300) / <alpha-value>)', 200:'rgb(var(--c-200) / <alpha-value>)', 100:'rgb(var(--c-100) / <alpha-value>)', 50:'rgb(var(--c-50) / <alpha-value>)' },
      accent: 'rgb(var(--accent) / <alpha-value>)',
    },
    fontFamily: { sans: ['Inter','ui-sans-serif','system-ui','-apple-system','Segoe UI','sans-serif'], display: ['"Playfair Display"','Georgia','serif'] },
    boxShadow: { lux: '0 1px 0 rgb(255 255 255 / .04) inset, 0 12px 32px -12px rgb(0 0 0 / .6)' },
  } },
  plugins: [],
}
