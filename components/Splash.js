import { useEffect, useState } from 'react'

// 起動スプラッシュ（Xアプリ風：白背景の中央に腕ロゴだけを静かに表示）
// - アイコン全体ではなく、腕のモチーフだけを抜き出して中央に置く（/api/icon/logo.png）
// - 出現時はロゴが0.7秒かけてふわっとフェードインする（拡大はしない）
// - 拡大アニメーションは付けない（本人の希望）。大きさと位置はiOS起動画像と揃えてあり、
//   起動画像→スプラッシュ→アプリ画面が境目なくつながる。消えるときは0.8秒かけてゆっくりフェード
// - 初回マウント時だけ表示する（画面遷移や復帰では出ない）
export default function Splash() {
  const [leaving, setLeaving] = useState(false)
  const [gone, setGone] = useState(false)

  useEffect(() => {
    const start = Date.now()
    let timer = null
    const tryHide = () => {
      const wait = Math.max(0, 900 - (Date.now() - start))
      timer = setTimeout(() => setLeaving(true), wait)
    }
    if (document.readyState === 'complete') tryHide()
    else window.addEventListener('load', tryHide, { once: true })
    // 保険: load が来なくても3秒で必ず消す
    const safety = setTimeout(() => setLeaving(true), 3000)
    return () => {
      if (timer) clearTimeout(timer)
      clearTimeout(safety)
      window.removeEventListener('load', tryHide)
    }
  }, [])

  useEffect(() => {
    if (!leaving) return
    const t = setTimeout(() => setGone(true), 820)
    return () => clearTimeout(t)
  }, [leaving])

  if (gone) return null

  return (
    <div
      className="fixed inset-0 z-[100] bg-white flex items-center justify-center"
      style={{
        opacity: leaving ? 0 : 1,
        transition: 'opacity 0.8s ease-in-out',
        pointerEvents: leaving ? 'none' : 'auto',
      }}
      aria-hidden="true"
    >
      <style>{`
        @keyframes splash-logo-in {
          from { opacity: 0; }
          to { opacity: 1; }
        }
      `}</style>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/api/icon/logo.png"
        alt=""
        style={{ width: '36vw', maxWidth: 170, height: 'auto', animation: 'splash-logo-in 0.7s ease-out both' }}
      />
    </div>
  )
}
