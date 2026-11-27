import Link from 'next/link'
import { useRouter } from 'next/router'
import { useEffect, useState } from 'react'
import { getTheme, loadThemeId } from '../lib/themes'

const NAV = [
  { href: '/', label: '概要' },
  { href: '/body-data', label: '身体' },
  { href: '/nutrition', label: '栄養' },
  { href: '/training', label: 'トレ' },
  { href: '/foods', label: '食品DB' },
  { href: '/inbody', label: 'InBody' },
  { href: '/more', label: '他' },
]

export default function Layout({ children }) {
  const router = useRouter()
  const [theme, setTheme] = useState(() => getTheme('01'))

  useEffect(() => {
    setTheme(getTheme(loadThemeId()))
    const onChange = () => setTheme(getTheme(loadThemeId()))
    window.addEventListener('mv3-theme-change', onChange)
    return () => window.removeEventListener('mv3-theme-change', onChange)
  }, [])

  return (
    <div className="min-h-screen pb-24 relative">
      {/* 背景テーマ（パステルグラデーション→薄グレーへフェード） */}
      <div
        aria-hidden
        className="fixed inset-x-0 top-0 h-[430px] pointer-events-none"
        style={{
          background: theme.css,
          WebkitMaskImage: 'linear-gradient(to bottom, black 55%, transparent 98%)',
          maskImage: 'linear-gradient(to bottom, black 55%, transparent 98%)',
        }}
      />
      <header className="relative">
        <div className="mx-auto max-w-3xl px-4 pt-5 pb-1 flex items-end gap-2">
          <span className="text-[28px] leading-none font-extrabold tracking-tight text-[#1c1c1e]">筋トレ・食事記録</span>
          <span className="text-[11px] font-bold bg-black/10 text-[#1c1c1e] rounded-full px-2 py-0.5 mb-0.5">v3</span>
        </div>
      </header>
      <main className="relative mx-auto max-w-3xl px-4 py-3">{children}</main>
      <nav className="fixed bottom-0 left-0 right-0 bg-white/85 backdrop-blur-xl border-t border-black/5 z-10">
        <div className="mx-auto max-w-3xl flex">
          {NAV.map((item) => {
            const active = router.pathname === item.href
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex-1 text-center pt-2 pb-3 text-[11px] font-semibold ${
                  active ? 'text-[#007aff]' : 'text-[#8e8e93]'
                }`}
              >
                <span className={`block mx-auto mb-0.5 h-1.5 w-1.5 rounded-full ${active ? 'bg-[#007aff]' : 'bg-transparent'}`} />
                {item.label}
              </Link>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
