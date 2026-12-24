import Link from 'next/link'
import ThemeSwitcher from '../components/ThemeSwitcher'
import Layout from '../components/Layout'

// ブラウズ（プレビュー準拠：白カード＋色付き丸アイコンの行リスト／背景テーマカード）
// アイコンは白抜き17px線画SVG、丸は直径30px
const P = {
  width: 17,
  height: 17,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: '#fff',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
}

const LINKS = [
  {
    href: '/inbody',
    label: 'InBody',
    desc: 'InBody測定の記録と推移',
    color: '#ff2d55',
    icon: (
      <svg {...P}>
        <path d="M4.5 17a8.5 8.5 0 1 1 15 0" />
        <path d="M12 15.5l4.2-4.7" />
        <circle cx="12" cy="15.5" r="1.3" />
      </svg>
    ),
  },
  {
    href: '/elecom',
    label: 'エレコム',
    desc: '家庭用体組成計の記録と部位別推移',
    color: '#5856d6',
    icon: (
      <svg {...P}>
        <rect x="5" y="3.5" width="14" height="17" rx="2.5" />
        <path d="M9.5 7h5" />
        <path d="M12 10.5v4M9.8 12.5h4.4" />
        <path d="M9 20.5h.01M15 20.5h.01" strokeWidth="2.4" />
      </svg>
    ),
  },
  {
    href: '/steps',
    label: '歩数・活動量',
    desc: '歩数の推移と目標カロリーの自動計算',
    color: '#34c759',
    icon: (
      <svg {...P}>
        <circle cx="13" cy="4" r="2" />
        <path d="M12 7l-1.5 4L8 13.5M10.5 11l2.5 2 1 4.5M12 7l2.5 2L17 8.5M10.5 11L9 15.5 7 19" />
      </svg>
    ),
  },
  {
    href: '/exercises',
    label: '種目マスター',
    desc: '種目の追加・削除',
    color: '#7ac70c',
    icon: (
      <svg {...P}>
        <path d="M6.5 6.5v11M3.8 9v6M17.5 6.5v11M20.2 9v6M6.5 12h11" />
      </svg>
    ),
  },
  {
    href: '/analysis',
    label: '分析',
    desc: 'リーンバルク分析（体重・除脂肪体重・体脂肪率）',
    color: '#af52de',
    icon: (
      <svg {...P}>
        <path d="M4 4v16h16" />
        <path d="M8.5 16v-5M12.5 16V8M16.5 16v-8" strokeWidth="2.6" />
      </svg>
    ),
  },
  {
    href: '/ai-report',
    label: 'AI解析',
    desc: '記録からAI用プロンプトを生成',
    color: '#32ade6',
    icon: (
      <svg {...P}>
        <path d="M12 4l1.6 4.4L18 10l-4.4 1.6L12 16l-1.6-4.4L6 10l4.4-1.6z" />
        <path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" strokeWidth="1.6" />
      </svg>
    ),
  },
  {
    href: '/training-summary',
    label: 'トレーニングまとめ',
    desc: 'SNS投稿用のサマリー',
    color: '#ff9500',
    icon: (
      <svg {...P}>
        <path d="M7 3.5h7.5L19 8v12.5H7z" />
        <path d="M14 3.5V8.5H19" />
        <path d="M9.8 13h4.4M9.8 16.5h4.4" />
      </svg>
    ),
  },
  {
    href: '/foods',
    label: '食品DB',
    desc: '食品データベースの検索・登録',
    color: '#5ac8fa',
    icon: (
      <svg {...P}>
        <path d="M5 4.5v15M8.2 4.5v15" strokeWidth="2.2" />
        <path d="M11.8 4.5v15M14.2 4.5v15" strokeWidth="1.3" />
        <path d="M17.4 4.5v15M19.8 4.5v15" strokeWidth="2.2" />
      </svg>
    ),
  },
  {
    href: '/data-management',
    label: 'データ管理',
    desc: 'バックアップ（JSON）と復元',
    color: '#8e8e93',
    icon: (
      <svg {...P}>
        <ellipse cx="12" cy="5.8" rx="7" ry="2.8" />
        <path d="M5 5.8v12.4c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V5.8" />
        <path d="M5 12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8" />
      </svg>
    ),
  },
]

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']

export default function More() {
  const now = new Date()
  const dateLabel = `${now.getMonth() + 1}月${now.getDate()}日（${WEEKDAYS[now.getDay()]}）`
  return (
    <Layout>
      <p className="text-[13px] text-[#8e8e93] font-semibold">{dateLabel}</p>
      <h1 className="text-[34px] leading-tight font-extrabold tracking-tight text-[#1c1c1e] mb-4">メニュー</h1>

      <div className="bg-white rounded-[20px] shadow-sm border border-black/5 px-4 py-1 mb-4">
        <ul className="divide-y divide-black/5">
          {LINKS.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="flex items-center gap-3 min-h-[52px] py-[11px]">
                <span
                  className="w-[30px] h-[30px] rounded-full flex items-center justify-center shrink-0"
                  style={{ backgroundColor: l.color }}
                >
                  {l.icon}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-base font-medium text-[#1c1c1e]">{l.label}</span>
                  <span className="block text-xs text-[#8e8e93]">{l.desc}</span>
                </span>
                <span className="text-[#c7c7cc] text-xl font-bold">›</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>

      <div className="bg-white rounded-[20px] shadow-sm border border-black/5 p-4">
        <div className="flex items-center gap-2 mb-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#ff2d55]" />
          <span className="font-bold text-[#1c1c1e]">背景テーマ</span>
        </div>
        <p className="text-sm text-slate-400 mb-3">背景のグラデーションを10種から選べます。</p>
        <ThemeSwitcher />
      </div>
    </Layout>
  )
}
