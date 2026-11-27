import Link from 'next/link'
import { useRouter } from 'next/router'
import { useEffect, useState } from 'react'
import { getTheme, loadThemeId } from '../lib/themes'

// 下部タブバー（プレビュー準拠：24px線画アイコン＋10pxラベル、選択中 #007aff／非選択 #8e8e93）
const ICON_PROPS = {
  width: 24,
  height: 24,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
}

const NAV = [
  {
    href: '/',
    label: '概要',
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M4 11l8-7.5L20 11" />
        <path d="M6 9.5V20h12V9.5" />
        <path d="M10 20v-5h4v5" />
      </svg>
    ),
  },
  {
    href: '/body-data',
    label: '身体',
    icon: (
      <svg {...ICON_PROPS}>
        <rect x="5" y="3.5" width="14" height="17" rx="2.5" />
        <path d="M9.5 7h5" />
        <path d="M9 20.5h.01M15 20.5h.01" strokeWidth="2.4" />
      </svg>
    ),
  },
  {
    href: '/nutrition',
    label: '栄養',
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M12 3.5c.8 2.8-1.2 4.3-2.3 5.7C8.6 10.6 8 11.9 8 13.3A4.2 4.2 0 0 0 12.2 17.5a4.2 4.2 0 0 0 4-4.2c0-1.1-.3-2-.9-2.9-.4.5-.9.9-1.5 1.1.2-2.6-.4-5.4-1.8-8z" />
        <path d="M12 20.5a2.6 2.6 0 0 1-2.6-2.6c0-1.2.7-2 2.6-3.9 1.9 1.9 2.6 2.7 2.6 3.9A2.6 2.6 0 0 1 12 20.5z" />
      </svg>
    ),
  },
  {
    href: '/training',
    label: 'トレ',
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M6.5 6.5v11M3.8 9v6M17.5 6.5v11M20.2 9v6M6.5 12h11" strokeWidth="2" />
      </svg>
    ),
  },
  {
    href: '/foods',
    label: '食品DB',
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M5 4.5v15M8.2 4.5v15" strokeWidth="2.2" />
        <path d="M11.8 4.5v15M14.2 4.5v15" strokeWidth="1.3" />
        <path d="M17.4 4.5v15M19.8 4.5v15" strokeWidth="2.2" />
      </svg>
    ),
  },
  {
    href: '/inbody',
    label: 'InBody',
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M4.5 17a8.5 8.5 0 1 1 15 0" />
        <path d="M12 15.5l4.2-4.7" />
        <circle cx="12" cy="15.5" r="1.3" />
        <path d="M6.2 12.5h.01M17.8 12.5h.01M12 7.5h.01" strokeWidth="2.4" />
      </svg>
    ),
  },
  {
    href: '/more',
    label: 'ブラウズ',
    icon: (
      <svg {...ICON_PROPS}>
        <rect x="4.5" y="4.5" width="6.5" height="6.5" rx="1.8" />
        <rect x="13" y="4.5" width="6.5" height="6.5" rx="1.8" />
        <rect x="4.5" y="13" width="6.5" height="6.5" rx="1.8" />
        <rect x="13" y="13" width="6.5" height="6.5" rx="1.8" />
      </svg>
    ),
  },
]

// ブラウズ配下の画面では「ブラウズ」タブを選択状態にする（プレビュー準拠）
const BROWSE_CHILDREN = ['/exercises', '/analysis', '/ai-report', '/training-summary', '/data-management']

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
        </div>
      </header>
      <main className="relative mx-auto max-w-3xl px-4 py-3">{children}</main>
      <nav className="fixed bottom-0 left-0 right-0 bg-[#f9f9f9]/85 backdrop-blur-xl border-t border-black/5 z-10">
        <div className="mx-auto max-w-3xl flex">
          {NAV.map((item) => {
            const active =
              router.pathname === item.href ||
              (item.href === '/more' && BROWSE_CHILDREN.includes(router.pathname))
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex-1 flex flex-col items-center justify-center min-h-[52px] pt-1.5 pb-2 ${
                  active ? 'text-[#007aff]' : 'text-[#8e8e93]'
                }`}
              >
                {item.icon}
                <span className="text-[10px] font-semibold mt-0.5">{item.label}</span>
              </Link>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
