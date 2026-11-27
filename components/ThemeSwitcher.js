import { useEffect, useState } from 'react'
import { THEMES, loadThemeId, saveThemeId } from '../lib/themes'

// 背景テーマの切り替えUI（10種のパステルグラデーション、2列グリッド＋名前つき＝プレビュー準拠）
export default function ThemeSwitcher() {
  const [current, setCurrent] = useState('01')

  useEffect(() => {
    setCurrent(loadThemeId())
    const onChange = () => setCurrent(loadThemeId())
    window.addEventListener('mv3-theme-change', onChange)
    return () => window.removeEventListener('mv3-theme-change', onChange)
  }, [])

  const pick = (id) => {
    setCurrent(id)
    saveThemeId(id)
  }

  return (
    <div className="grid grid-cols-2 gap-2">
      {THEMES.map((t) => (
        <button
          key={t.id}
          onClick={() => pick(t.id)}
          className={`rounded-2xl overflow-hidden border-2 text-left bg-white ${
            current === t.id ? 'border-[#007aff]' : 'border-black/5'
          }`}
          aria-label={t.name}
        >
          <span className="block h-9" style={{ background: t.css, backgroundColor: '#f2f2f7' }} />
          <span className="block text-[11px] font-semibold text-[#1c1c1e] px-2 py-1.5">{t.name}</span>
        </button>
      ))}
    </div>
  )
}
