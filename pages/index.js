import { useEffect, useState } from 'react'
import Link from 'next/link'
import Layout from '../components/Layout'
import { api } from '../lib/client'

function WeightChart({ rows }) {
  // rows: [{date, weight}] 古い順。実測値（細線＋点）＋7日移動平均（太線）
  if (!rows || rows.length < 2) return null
  const w = 320
  const h = 90
  const weights = rows.map((r) => r.weight)
  const ma = weights.map((_, i) => {
    const slice = weights.slice(Math.max(0, i - 6), i + 1).filter((v) => v != null)
    return slice.length ? slice.reduce((s, x) => s + x, 0) / slice.length : null
  })
  const all = [...weights, ...ma].filter((v) => v != null)
  const min = Math.min(...all) - 0.5
  const max = Math.max(...all) + 0.5
  const toXY = (v, i) => {
    const x = (i / (rows.length - 1)) * (w - 16) + 8
    const y = h - 10 - ((v - min) / (max - min)) * (h - 24)
    return `${x},${y}`
  }
  const pts = rows.map((r, i) => toXY(r.weight, i))
  const maPts = ma.map((v, i) => (v == null ? null : toXY(v, i))).filter(Boolean)
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full">
        <polyline points={pts.join(' ')} fill="none" stroke="#d3a6f2" strokeWidth="1.5" strokeLinejoin="round" />
        <polyline points={maPts.join(' ')} fill="none" stroke="#af52de" strokeWidth="3" strokeLinejoin="round" />
        {rows.map((r, i) => {
          const [x, y] = pts[i].split(',').map(Number)
          return <circle key={r.date} cx={x} cy={y} r="2.5" fill="#d3a6f2" />
        })}
      </svg>
      <div className="text-[10px] text-slate-400 font-bold mt-0.5">太線：7日移動平均</div>
    </div>
  )
}


export default function Home() {
  const [data, setData] = useState(null)
  const [bodyRows, setBodyRows] = useState([])

  useEffect(() => {
    ;(async () => {
      const res = await api('/api/dashboard')
      if (res.ok) setData(await res.json())
      const b = await api('/api/body-data')
      if (b.ok) {
        const rows = await b.json()
        setBodyRows([...rows].reverse().slice(-30))
      }
    })()
  }, [])

  const latest = data?.latestBody
  const month = data?.month
  const todayN = data?.todayNutrition

  // 前回記録との体重差（プレビューの「前日比」表示）
  const prevDiff = (() => {
    if (bodyRows.length < 2) return null
    const last = bodyRows[bodyRows.length - 1]
    const prev = bodyRows[bodyRows.length - 2]
    if (last?.weight == null || prev?.weight == null) return null
    return Math.round((last.weight - prev.weight) * 10) / 10
  })()

  return (
    <Layout>
      <Link href="/body-data" className="block bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-5">
        <div className="flex items-center justify-between">
          <span className="text-[#af52de] font-bold text-sm">身体測定</span>
          <span className="text-xs text-slate-400">{latest?.date || ''} ›</span>
        </div>
        <div className="mt-1">
          {latest ? (
            <>
              <div className="text-[34px] leading-tight font-extrabold">
                {latest.weight}<span className="text-base font-semibold text-slate-500"> kg</span>
              </div>
              {latest.body_fat_percentage != null && (
                <div className="text-lg font-bold text-slate-600">体脂肪率 {latest.body_fat_percentage}%</div>
              )}
              {prevDiff != null && (
                <div className="text-sm font-bold text-slate-400">
                  前日比 {prevDiff > 0 ? '+' : ''}{prevDiff.toFixed(1)}kg
                </div>
              )}
            </>
          ) : (
            <div className="text-lg font-bold mt-2">まだ記録がありません</div>
          )}
        </div>
        {bodyRows.length >= 2 && (
          <div className="mt-2">
            <WeightChart rows={bodyRows} />
          </div>
        )}
      </Link>

      <Link href="/analysis" className="block mb-4">
        <div className="flex items-center justify-between mb-2">
          <span className="ribbon text-sm">今月のサマリー</span>
          <span className="text-slate-300 font-bold">›</span>
        </div>
        <div className="grid grid-cols-3 gap-2">
        <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-3 text-center">
          <div className="text-xs text-slate-400 font-bold">体重変化</div>
          <div className="text-xl font-extrabold">
            {month?.weightChange == null ? '—' : `${month.weightChange > 0 ? '+' : ''}${month.weightChange.toFixed(1)}kg`}
          </div>
        </div>
        <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-3 text-center">
          <div className="text-xs text-slate-400 font-bold">平均カロリー</div>
          <div className="text-xl font-extrabold">{month?.avgCalories ?? '—'}{month?.avgCalories != null && <span className="text-xs"> kcal</span>}</div>
        </div>
        <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-3 text-center">
          <div className="text-xs text-slate-400 font-bold">トレーニング</div>
          <div className="text-xl font-extrabold">{month?.trainingDays ?? 0}<span className="text-xs"> 日</span></div>
        </div>
        </div>
      </Link>

      <span className="ribbon text-sm mb-2">今日の栄養</span>
      <Link href="/nutrition" className="block bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4">
        {todayN ? (
          <div className="flex justify-around text-center">
            <div><div className="text-2xl font-extrabold">{Math.round(todayN.calories)}</div><div className="text-xs text-slate-400 font-bold">kcal</div></div>
            <div><div className="text-2xl font-extrabold">{Math.round(todayN.protein)}g</div><div className="text-xs text-slate-400 font-bold">たんぱく質</div></div>
            <div><div className="text-2xl font-extrabold">{Math.round(todayN.fat)}g</div><div className="text-xs text-slate-400 font-bold">脂質</div></div>
            <div><div className="text-2xl font-extrabold">{Math.round(todayN.carbs)}g</div><div className="text-xs text-slate-400 font-bold">炭水化物</div></div>
          </div>
        ) : (
          <p className="text-sm text-slate-400">今日の栄養はまだ未記録です。栄養タブからどうぞ。</p>
        )}
      </Link>

      <span className="ribbon text-sm mb-2">種目別 累計セット数 TOP5</span>
      <Link href="/training" className="block bg-white rounded-[22px] shadow-sm border border-black/5 p-4">
        {(data?.topExercises || []).length === 0 && <p className="text-sm text-slate-400">記録がありません</p>}
        <ul className="divide-y">
          {(data?.topExercises || []).map((t) => (
            <li key={t.exercise} className="py-1.5 flex justify-between text-sm">
              <span className="font-bold">{t.exercise}</span>
              <span className="text-slate-500">{t.total_sets} セット</span>
            </li>
          ))}
        </ul>
      </Link>
    </Layout>
  )
}
