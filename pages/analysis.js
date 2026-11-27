import { useEffect, useState } from 'react'
import Layout from '../components/Layout'
import BackToBrowse from '../components/BackToBrowse'
import Cat from '../components/Cat'
import { api } from '../lib/client'

const CARD = 'bg-white rounded-[20px] shadow-sm border border-black/5 p-4 mb-3'

// 折れ線グラフ（プレビュー準拠：320x118、縦軸に目盛＋単位、横軸に日付、系列は単一単位のみ）
function MiniChart({ rows, valueKey, color, unit }) {
  if (!rows || rows.length < 2) return <p className="text-sm text-slate-400">データが2件以上必要です</p>
  const data = rows.filter((r) => r[valueKey] != null)
  if (data.length < 2) return <p className="text-sm text-slate-400">データが2件以上必要です</p>
  const values = data.map((r) => r[valueKey])
  const rawMin = Math.min(...values)
  const rawMax = Math.max(...values)
  const pad = Math.max((rawMax - rawMin) * 0.15, unit === '%' ? 0.5 : 0.3)
  const min = rawMin - pad
  const max = rawMax + pad
  const W = 320
  const H = 118
  const L = 36 // 左: 目盛ラベル幅
  const R = 6
  const T = 8
  const B = 18 // 下: 日付ラベル幅
  const iw = W - L - R
  const ih = H - T - B
  const X = (i) => L + (i / (data.length - 1)) * iw
  const Y = (v) => T + (1 - (v - min) / (max - min)) * ih
  const pts = data.map((r, i) => `${X(i)},${Y(r[valueKey])}`)
  const ticks = [0, 1, 2, 3].map((i) => min + ((max - min) * i) / 3)
  const fmtTick = (v) => (unit === '%' ? v.toFixed(1) : Math.round(v * 10) / 10)
  const fmtDate = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`
  const first = values[0]
  const last = values[values.length - 1]
  const delta = last - first
  const midIdx = Math.floor((data.length - 1) / 2)
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={L} x2={W - R} y1={Y(t)} y2={Y(t)} stroke="#e5e5ea" strokeWidth="0.5" />
            <text x={L - 4} y={Y(t) + 3} textAnchor="end" fontSize="8.5" fill={color} fontWeight="700">
              {fmtTick(t)}
            </text>
          </g>
        ))}
        <text x={L - 4} y={T + 2} textAnchor="end" fontSize="8.5" fill="#8e8e93">
          {unit}
        </text>
        <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {[0, midIdx, data.length - 1].map((i) => (
          <text key={i} x={X(i)} y={H - 4} textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'} fontSize="8.5" fill="#8e8e93">
            {fmtDate(data[i].date)}
          </text>
        ))}
      </svg>
      <div className="flex justify-between items-baseline text-xs text-slate-400 mt-1">
        <span>
          {first}
          {unit}
        </span>
        <span className="font-bold text-[#1c1c1e] text-[13px]">
          {delta >= 0 ? '+' : ''}
          {delta.toFixed(1)}
          {unit}
        </span>
        <span>
          {last}
          {unit}
        </span>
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
      <h1 className="text-[34px] leading-tight font-extrabold tracking-tight text-[#1c1c1e] mb-4">分析</h1>

      <div className={CARD}>
        <Cat color="#af52de">リーンバルク分析</Cat>
        <p className="text-base font-bold text-[#1c1c1e] mb-1">{verdict}</p>
        <p className="text-[13px] leading-relaxed text-slate-500">
          直近の記録: 平均 {avgCal ?? '—'} kcal/日
          {weightDelta != null && ` ・ 体重変化 ${weightDelta >= 0 ? '+' : ''}${weightDelta.toFixed(1)}kg`}
        </p>
      </div>

      <div className={CARD}>
        <Cat color="#af52de">体重推移</Cat>
        <MiniChart rows={body} valueKey="weight" color="#af52de" unit="kg" />
      </div>

      <div className={CARD}>
        <Cat color="#34c759">除脂肪体重（筋肉量の目安）</Cat>
        <MiniChart rows={lbmRows} valueKey="lbm" color="#34c759" unit="kg" />
      </div>

      <div className={CARD}>
        <Cat color="#ff2d55">体脂肪率推移</Cat>
        <MiniChart rows={body} valueKey="body_fat_percentage" color="#ff2d55" unit="%" />
      </div>
    </Layout>
  )
}
