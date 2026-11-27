import { useEffect, useState } from 'react'

// 起動スプラッシュ（Xアプリ風：白背景にアイコンだけが拡大して現れる）
// - ホーム画面のアイコンがそのまま大きくなって画面に広がるような動き
// - 文字や読み込み表示は出さず、読み込みが終わったらアプリ画面へクロスフェード
// - 初回マウント時だけ表示する（画面遷移や復帰では出ない）
export default function Splash() {
  const [phase, setPhase] = useState('show') // show -> leaving -> gone
  const [gone, setGone] = useState(false)

  useEffect(() => {
    const start = Date.now()
    let timer = null
    const tryHide = () => {
      const wait = Math.max(0, 900 - (Date.now() - start))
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
    const t = setTimeout(() => setGone(true), 520)
    return () => clearTimeout(t)
  }, [phase])

  if (gone) return null

  return (
    <div
      className="fixed inset-0 z-[100] bg-white flex items-center justify-center"
      style={{
        opacity: phase === 'leaving' ? 0 : 1,
        transition: 'opacity 0.5s ease',
        pointerEvents: phase === 'leaving' ? 'none' : 'auto',
      }}
      aria-hidden="true"
    >
      <style>{`
        @keyframes splash-zoom {
          0% { transform: scale(0.36); opacity: 0; }
          25% { opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
      `}</style>
      <div
        style={{
          animation: 'splash-zoom 0.8s cubic-bezier(0.22, 0.9, 0.26, 1) both',
          transform: phase === 'leaving' ? 'scale(1.07)' : undefined,
          transition: 'transform 0.5s ease',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/api/icon/512.png?v=1" alt="" width={168} height={168} className="rounded-[38px]" />
      </div>
    </div>
  )
}
