import { useEffect, useState } from 'react'
import Layout from '../components/Layout'
import BackToBrowse from '../components/BackToBrowse'
import { api } from '../lib/client'

function MiniChart({ rows, valueKey, color, unit }) {
  if (!rows || rows.length < 2) return <p className="text-sm text-slate-400">データが2件以上必要です</p>
  const w = 320
  const h = 80
  const values = rows.map((r) => r[valueKey]).filter((v) => v != null)
  if (values.length < 2) return <p className="text-sm text-slate-400">データが2件以上必要です</p>
  const min = Math.min(...values) - 0.5
  const max = Math.max(...values) + 0.5
  const pts = rows
    .filter((r) => r[valueKey] != null)
    .map((r, i, arr) => {
      const x = (i / (arr.length - 1)) * (w - 16) + 8
      const y = h - 8 - ((r[valueKey] - min) / (max - min)) * (h - 20)
      return `${x},${y}`
    })
  const first = values[0]
  const last = values[values.length - 1]
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full">
        <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
      </svg>
      <div className="text-sm text-slate-500 flex justify-between">
        <span>{rows[0].date}</span>
        <span className="font-bold text-slate-700">
          {first}{unit} → {last}{unit}（{last - first >= 0 ? '+' : ''}{(last - first).toFixed(1)}）
        </span>
        <span>{rows[rows.length - 1].date}</span>
      </div>
    </div>
  )
}

export default function Analysis() {
  const [body, setBody] = useState([])
  const [nutrition, setNutrition] = useState([])

  useEffect(() => {
    ;(async () => {
      const b = await api('/api/body-data')
      if (b.ok) setBody([...(await b.json())].reverse())
      const n = await api('/api/nutrition')
      if (n.ok) setNutrition(await n.json())
    })()
  }, [])

  const lbmRows = body
    .filter((r) => r.weight != null && r.body_fat_percentage != null)
    .map((r) => ({ date: r.date, lbm: Math.round(r.weight * (1 - r.body_fat_percentage / 100) * 10) / 10 }))

  // 直近30日の平均カロリーと体重変化からペースを判定
  const recent = nutrition.slice(0, 30)
  const avgCal = recent.length
    ? Math.round(recent.reduce((s, r) => s + (r.calories || 0), 0) / recent.length)
    : null
  const last30 = body.slice(-30)
  const weightDelta = last30.length >= 2 ? last30[last30.length - 1].weight - last30[0].weight : null
  let verdict = 'データが揃うと判定が出ます'
  if (weightDelta != null) {
    if (weightDelta <= -0.2) verdict = '減量ペースです。筋量（除脂肪体重）が落ちていないか下のグラフで確認を。'
    else if (weightDelta >= 0.2) verdict = '増量ペースです。リーンバルクの目安は月+0.5〜1kg程度。'
    else verdict = 'ほぼ維持ペースです。'
  }

  return (
    <Layout>
      <BackToBrowse />
      <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4">
        <span className="ribbon text-sm mb-3">リーンバルク分析</span>
        <p className="text-sm font-bold mb-1">{verdict}</p>
        <p className="text-sm text-slate-500">
          直近の記録: 平均 {avgCal ?? '—'} kcal/日
          {weightDelta != null && ` ・ 体重変化 ${weightDelta >= 0 ? '+' : ''}${weightDelta.toFixed(1)}kg`}
        </p>
      </div>

      <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4">
        <span className="ribbon text-sm mb-3">体重推移</span>
        <MiniChart rows={body} valueKey="weight" color="#1c9dff" unit="kg" />
      </div>

      <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4">
        <span className="ribbon text-sm mb-3">除脂肪体重（筋肉量の目安）</span>
        <MiniChart rows={lbmRows} valueKey="lbm" color="#12b76a" unit="kg" />
      </div>

      <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4">
        <span className="ribbon text-sm mb-3">体脂肪率推移</span>
        <MiniChart rows={body} valueKey="body_fat_percentage" color="#ff6b57" unit="%" />
      </div>
    </Layout>
  )
}
