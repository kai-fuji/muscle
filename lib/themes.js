// 背景テーマ（ヘルスケア風パステルグラデーション 10種）
// 気分で切り替えられる。選択は localStorage 'mv3-theme' に保存される。
export const THEMES = [
  {
    id: '01',
    name: 'オリジナルピーチ',
    css:
      'radial-gradient(420px 420px at 88% -40px, rgba(255,160,115,0.95), rgba(255,160,115,0) 70%),' +
      'radial-gradient(380px 380px at 6% 130px, rgba(196,176,246,0.85), rgba(196,176,246,0) 70%),' +
      'linear-gradient(160deg, #ffbe96 0%, #ffafb9 38%, #dacdf2 72%, #cad6f8 100%)',
  },
  {
    id: '02',
    name: 'さくらピンク',
    css:
      'radial-gradient(400px 400px at 86% -30px, rgba(255,168,196,0.9), rgba(255,168,196,0) 70%),' +
      'radial-gradient(360px 360px at 8% 140px, rgba(218,184,248,0.8), rgba(218,184,248,0) 70%),' +
      'linear-gradient(165deg, #ffd4e2 0%, #ffbace 52%, #eacaf8 100%)',
  },
  {
    id: '03',
    name: 'ミントスカイ',
    css:
      'radial-gradient(400px 400px at 88% -30px, rgba(150,234,210,0.9), rgba(150,234,210,0) 70%),' +
      'radial-gradient(380px 380px at 8% 130px, rgba(176,204,250,0.85), rgba(176,204,250,0) 70%),' +
      'linear-gradient(160deg, #baf2da 0%, #b0e4f2 52%, #c8d0fc 100%)',
  },
  {
    id: '04',
    name: 'レモンピーチ',
    css:
      'radial-gradient(420px 420px at 86% -40px, rgba(255,220,128,0.95), rgba(255,220,128,0) 70%),' +
      'radial-gradient(360px 360px at 8% 140px, rgba(255,178,178,0.8), rgba(255,178,178,0) 70%),' +
      'linear-gradient(165deg, #fff0b2 0%, #ffd49e 52%, #ffbabe 100%)',
  },
  {
    id: '05',
    name: 'ラベンダーブルー',
    css:
      'radial-gradient(400px 400px at 88% -30px, rgba(192,184,250,0.9), rgba(192,184,250,0) 70%),' +
      'radial-gradient(380px 380px at 8% 130px, rgba(166,220,242,0.85), rgba(166,220,242,0) 70%),' +
      'linear-gradient(160deg, #d4cafc 0%, #b8cefa 52%, #b0e8f0 100%)',
  },
  {
    id: '06',
    name: 'ローズクリーム',
    css:
      'radial-gradient(400px 400px at 86% -30px, rgba(255,194,186,0.9), rgba(255,194,186,0) 70%),' +
      'radial-gradient(340px 340px at 10% 140px, rgba(240,196,230,0.8), rgba(240,196,230,0) 70%),' +
      'linear-gradient(170deg, #ffdcd0 0%, #fdcad6 52%, #f2d6ec 100%)',
  },
  {
    id: '07',
    name: 'スカイサンライズ',
    css:
      'radial-gradient(420px 420px at 88% -40px, rgba(255,178,138,0.95), rgba(255,178,138,0) 70%),' +
      'radial-gradient(380px 380px at 6% 150px, rgba(182,210,246,0.85), rgba(182,210,246,0) 70%),' +
      'linear-gradient(155deg, #ffca9e 0%, #ffb8ca 40%, #c2caf8 75%, #aee2f2 100%)',
  },
  {
    id: '08',
    name: 'グレープソーダ',
    css:
      'radial-gradient(400px 400px at 86% -30px, rgba(220,168,246,0.9), rgba(220,168,246,0) 70%),' +
      'radial-gradient(360px 360px at 8% 140px, rgba(174,202,248,0.85), rgba(174,202,248,0) 70%),' +
      'linear-gradient(165deg, #e4baf8 0%, #cabafa 52%, #aed4f8 100%)',
  },
  {
    id: '09',
    name: '抹茶ミルク',
    css:
      'radial-gradient(400px 400px at 88% -30px, rgba(202,238,168,0.9), rgba(202,238,168,0) 70%),' +
      'radial-gradient(360px 360px at 8% 140px, rgba(182,224,236,0.85), rgba(182,224,236,0) 70%),' +
      'linear-gradient(160deg, #def2c6 0%, #caeed4 52%, #c0e6f0 100%)',
  },
  {
    id: '10',
    name: 'コーラルバイオレット',
    css:
      'radial-gradient(430px 430px at 88% -40px, rgba(255,158,138,0.95), rgba(255,158,138,0) 70%),' +
      'radial-gradient(380px 380px at 6% 150px, rgba(176,186,242,0.85), rgba(176,186,242,0) 70%),' +
      'linear-gradient(155deg, #ffb29e 0%, #f8a8ca 48%, #b8c0f0 100%)',
  },
]

export const DEFAULT_THEME = '01'

export function getTheme(id) {
  return THEMES.find((t) => t.id === id) || THEMES[0]
}

export function loadThemeId() {
  if (typeof window === 'undefined') return DEFAULT_THEME
  try {
    return window.localStorage.getItem('mv3-theme') || DEFAULT_THEME
  } catch {
    return DEFAULT_THEME
  }
}

export function saveThemeId(id) {
  try {
    window.localStorage.setItem('mv3-theme', id)
  } catch {}
  window.dispatchEvent(new Event('mv3-theme-change'))
}
