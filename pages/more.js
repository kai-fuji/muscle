import Link from 'next/link'
import ThemeSwitcher from '../components/ThemeSwitcher'
import Layout from '../components/Layout'

const LINKS = [
  { href: '/exercises', label: '種目マスター', desc: '種目の追加・削除' },
  { href: '/analysis', label: '分析', desc: 'リーンバルク分析（体重・除脂肪体重・体脂肪率）' },
  { href: '/ai-report', label: 'AI解析', desc: '記録からAI用プロンプトを生成' },
  { href: '/training-summary', label: 'トレーニングまとめ', desc: 'SNS投稿用のサマリー' },
  { href: '/data-management', label: 'データ管理', desc: 'バックアップ（JSON）と復元' },
]

export default function More() {
  return (
    <Layout>
      <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4">
        <span className="ribbon text-sm mb-3">背景テーマ</span>
        <p className="text-sm text-slate-400 mb-3">気分に合わせて背景のグラデーションを切り替えられます。</p>
        <ThemeSwitcher />
      </div>
      <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4">
        <span className="ribbon text-sm mb-3">その他の機能</span>
        <ul className="divide-y">
          {LINKS.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="py-3 flex items-center gap-2">
                <span className="flex-1">
                  <span className="font-bold block">{l.label}</span>
                  <span className="text-sm text-slate-400">{l.desc}</span>
                </span>
                <span className="text-slate-300 font-bold">›</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </Layout>
  )
}
