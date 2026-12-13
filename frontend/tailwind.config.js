/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { 950: '#0B0A10', 900: '#14131C', 850: '#191823', 800: '#201E2C', 700: '#2C2A3B', 600: '#3D3A52' },
        paper: { DEFAULT: '#F2F0F8', dim: '#C9C5D8' },
        mist: '#9590AD',
        accent: { DEFAULT: '#8B7BFF', soft: '#B6ABFF', deep: '#6553F0' },
        gain: '#3DDC97',
        loss: '#FF6B81',
        sky: '#63B3FF',
        amber: '#F6B95C',
      },
      fontFamily: {
        sans: ['"Onest Variable"', 'system-ui', 'sans-serif'],
        display: ['"Unbounded Variable"', '"Onest Variable"', 'system-ui', 'sans-serif'],
      },
      borderRadius: { xl: '14px', '2xl': '20px', '3xl': '28px' },
      boxShadow: {
        glow: '0 0 0 1px rgba(139,123,255,0.35), 0 8px 32px -8px rgba(139,123,255,0.45)',
        card: 'inset 0 1px 0 rgba(255,255,255,0.04), 0 1px 2px rgba(0,0,0,0.3)',
      },
    },
  },
  plugins: [],
}
