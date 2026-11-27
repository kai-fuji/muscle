import { useEffect, useState } from 'react'
import { THEMES, loadThemeId, saveThemeId } from '../lib/themes'

// 背景テーマの切り替えUI（10種のパステルグラデーション）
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
    <div>
      <div className="grid grid-cols-5 gap-2">
        {THEMES.map((t) => (
          <button
            key={t.id}
            onClick={() => pick(t.id)}
            className={`h-16 rounded-2xl border-2 ${current === t.id ? 'border-[#007aff]' : 'border-black/5'}`}
            style={{ background: t.css, backgroundColor: '#f2f2f7' }}
            aria-label={t.name}
          />
        ))}
      </div>
      <div className="text-sm text-slate-500 mt-2">
        現在: {THEMES.find((t) => t.id === current)?.name}（タップで即切り替え、この端末に保存されます）
      </div>
    </div>
  )
}
