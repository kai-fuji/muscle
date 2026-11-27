import { useEffect, useState } from 'react'

// 起動スプラッシュ（ホーム画面アイコンから立ち上がるネイティブアプリ風）
// - アイコンが拡大しながら現れ、アプリ名と読み込みドットが出る
// - ページの読み込み完了かつ最低表示時間（1.2秒）を過ぎたら、広がりながらフェードアウト
// - 初回マウント時だけ表示する（画面遷移や復帰では出ない）
export default function Splash() {
  const [phase, setPhase] = useState('show') // show -> leaving -> gone
  const [gone, setGone] = useState(false)

  useEffect(() => {
    const start = Date.now()
    let timer = null
    const tryHide = () => {
      const wait = Math.max(0, 1200 - (Date.now() - start))
      timer = setTimeout(() => setPhase('leaving'), wait)
    }
    if (document.readyState === 'complete') tryHide()
    else window.addEventListener('load', tryHide, { once: true })
    // 保険: load が来なくても3秒で必ず消す
    const safety = setTimeout(() => setPhase((p) => (p === 'show' ? 'leaving' : p)), 3000)
    return () => {
      if (timer) clearTimeout(timer)
      clearTimeout(safety)
      window.removeEventListener('load', tryHide)
    }
  }, [])

  useEffect(() => {
    if (phase !== 'leaving') return
    const t = setTimeout(() => setGone(true), 480)
    return () => clearTimeout(t)
  }, [phase])

  if (gone) return null

  return (
    <div
      className="fixed inset-0 z-[100] bg-white flex flex-col items-center justify-center"
      style={{
        opacity: phase === 'leaving' ? 0 : 1,
        transition: 'opacity 0.45s ease',
        pointerEvents: phase === 'leaving' ? 'none' : 'auto',
      }}
      aria-hidden="true"
    >
      <style>{`
        @keyframes splash-icon-in {
          0% { transform: scale(0.5); opacity: 0; }
          60% { transform: scale(1.04); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes splash-fade-up {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes splash-dot {
          0%, 60%, 100% { opacity: 0.25; transform: translateY(0); }
          30% { opacity: 1; transform: translateY(-3px); }
        }
      `}</style>
      <div
        style={{
          animation: 'splash-icon-in 0.65s cubic-bezier(0.2, 0.9, 0.3, 1.15) both',
          transform: phase === 'leaving' ? 'scale(1.12)' : undefined,
          transition: 'transform 0.45s ease',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/api/icon/512.png?v=1"
          alt=""
          width={112}
          height={112}
          className="rounded-[26px] shadow-[0_18px_40px_rgba(30,20,40,0.18)]"
        />
      </div>
      <div
        className="mt-5 text-[20px] font-bold text-[#1c1c1e] tracking-tight"
        style={{ animation: 'splash-fade-up 0.5s ease 0.25s both' }}
      >
        筋トレ・食事記録
      </div>
      <div className="mt-6 flex gap-1.5" style={{ animation: 'splash-fade-up 0.5s ease 0.5s both' }}>
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="w-2 h-2 rounded-full bg-[#8e8e93]"
            style={{ animation: `splash-dot 1.1s ease-in-out ${i * 0.18}s infinite` }}
          />
        ))}
      </div>
    </div>
  )
}
