/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './pages/**/*.{js,jsx}',
    './components/**/*.{js,jsx}',
  ],
  theme: {
    extend: {
      // iOS ヘルスケア風システムカラー（クラス名は互換のため sleep のまま）
      colors: {
        sleep: {
          blue: '#007aff',
          deep: '#0063e0',
          sky: '#a8c8f8',
          cyan: '#5ac8fa',
          green: '#34c759',
          greendeep: '#248a3d',
          coral: '#ff453a',
          orange: '#ff9500',
          teal: '#5ac8fa',
          yellow: '#ffd60a',
          pink: '#ff2d55',
          purple: '#af52de',
        },
      },
      borderRadius: {
        '4xl': '2rem',
      },
    },
  },
  plugins: [],
}
