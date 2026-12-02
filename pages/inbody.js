import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
} from 'chart.js'
import { Line } from 'react-chartjs-2'
import Layout from '../components/Layout'
import BackToBrowse from '../components/BackToBrowse'
import { api, todayStr } from '../lib/client'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend)

const ACCENT = '#ff2d55'

const MAIN_FIELDS = [
  { key: 'weight', label: '体重 kg' },
  { key: 'body_fat_percentage', label: '体脂肪率 %' },
  { key: 'skeletal_muscle_mass', label: '骨格筋量 kg' },
  { key: 'muscle_mass', label: '筋肉量 kg' },
  { key: 'body_fat_mass', label: '体脂肪量 kg' },
  { key: 'basal_metabolic_rate', label: '基礎代謝 kcal' },
  { key: 'inbody_score', label: 'InBody点数' },
]

const PARTS = [
  { key: 'right_arm', label: '右腕' },
  { key: 'left_arm', label: '左腕' },
  { key: 'trunk', label: '体幹' },
  { key: 'right_leg', label: '右脚' },
  { key: 'left_leg', label: '左脚' },
]

const SEG_MUSCLE_FIELDS = PARTS.map((p) => ({ key: `${p.key}_muscle`, label: `${p.label} 筋肉量 kg` }))
const SEG_FAT_FIELDS = PARTS.map((p) => ({ key: `${p.key}_fat`, label: `${p.label} 体脂肪量 kg` }))

const METRICS = [
  { key: 'weight', label: '体重', unit: 'kg', color: '#ff2d55' },
  { key: 'body_fat_percentage', label: '体脂肪率', unit: '%', color: '#ff9500' },
  { key: 'skeletal_muscle_mass', label: '骨格筋量', unit: 'kg', color: '#34c759' },
  { key: 'body_fat_mass', label: '体脂肪量', unit: 'kg', color: '#af52de' },
]

const PERIODS = [
  ['3m', '3か月', 3],
  ['6m', '6か月', 6],
  ['1y', '1年', 12],
  ['all', '全期間', null],
]

// 期間で絞る（rows は古い順）。基準は最新の記録日
function filterByPeriod(ascRows, months) {
  if (!months || ascRows.length === 0) return ascRows
  const latest = ascRows[ascRows.length - 1].date
  const d = new Date(`${latest}T00:00:00`)
  d.setMonth(d.getMonth() - months)
  const cutoff = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return ascRows.filter((r) => r.date >= cutoff)
}

function chartOptions(label, unit) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
      tooltip: {
        callbacks: {
          label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y}${unit}`,
        },
      },
    },
    scales: {
      x: {
        ticks: { maxTicksLimit: 6, font: { size: 10 } },
        grid: { display: false },
      },
      y: {
        title: { display: true, text: `${label}（${unit}）`, font: { size: 11 } },
        ticks: { font: { size: 10 } },
        grid: { color: 'rgba(0,0,0,0.05)' },
      },
    },
  }
}

function MetricChart({ rows, metric }) {
  const data = useMemo(
    () => ({
      labels: rows.map((r) => r.date.slice(5).replace('-', '/')),
      datasets: [
        {
          label: metric.label,
          data: rows.map((r) => (r[metric.key] == null ? null : Number(r[metric.key]))),
          borderColor: metric.color,
          backgroundColor: metric.color,
          borderWidth: 2.5,
          pointRadius: 3,
          tension: 0.2,
          spanGaps: true,
        },
      ],
    }),
    [rows, metric]
  )
  const options = useMemo(() => chartOptions(metric.label, metric.unit), [metric])
  return (
    <div className="h-52">
      <Line data={data} options={options} />
    </div>
  )
}

function SegmentChart({ rows, part }) {
  const data = useMemo(
    () => ({
      labels: rows.map((r) => r.date.slice(5).replace('-', '/')),
      datasets: [
        {
          label: `${part.label} 筋肉量`,
          data: rows.map((r) => (r[`${part.key}_muscle`] == null ? null : Number(r[`${part.key}_muscle`]))),
          borderColor: '#34c759',
          backgroundColor: '#34c759',
          borderWidth: 2.5,
          pointRadius: 3,
          tension: 0.2,
          spanGaps: true,
        },
        {
          label: `${part.label} 体脂肪量`,
          data: rows.map((r) => (r[`${part.key}_fat`] == null ? null : Number(r[`${part.key}_fat`]))),
          borderColor: '#ff9500',
          backgroundColor: '#ff9500',
          borderWidth: 2.5,
          pointRadius: 3,
          tension: 0.2,
          spanGaps: true,
        },
      ],
    }),
    [rows, part]
  )
  const options = useMemo(() => chartOptions(`${part.label} 筋肉量・体脂肪量`, 'kg'), [part])
  return (
    <div className="h-52">
      <Line data={data} options={options} />
    </div>
  )
}

function fmtDiff(cur, prev, unit) {
  if (cur == null || prev == null) return null
  const d = Math.round((Number(cur) - Number(prev)) * 10) / 10
  if (d === 0) return `±0${unit}`
  return `${d > 0 ? '+' : ''}${d}${unit}`
}

export default function Inbody() {
  const [rows, setRows] = useState([])
  const [date, setDate] = useState(todayStr())
  const [values, setValues] = useState({})
  const [message, setMessage] = useState('')
  const [showSeg, setShowSeg] = useState(false)
  const [metric, setMetric] = useState(METRICS[0])
  const [period, setPeriod] = useState('all')
  const [part, setPart] = useState(PARTS[0])

  const load = useCallback(async () => {
    const res = await api('/api/inbody')
    if (res.ok) setRows(await res.json())
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function submit(e) {
    e.preventDefault()
    setMessage('')
    const res = await api('/api/inbody', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date, ...values }),
    })
    if (res.ok) {
      setMessage('保存しました')
      setValues({})
      load()
    } else {
      const d = await res.json().catch(() => ({}))
      setMessage(d.error || '保存に失敗しました')
    }
  }

  async function remove(d) {
    if (!confirm(`${d} のInBody記録を削除しますか？`)) return
    const res = await api(`/api/inbody?date=${d}`, { method: 'DELETE' })
    if (res.ok) load()
  }

  // APIは新しい順で返す。グラフ用に古い順へ
  const ascRows = useMemo(() => [...rows].reverse(), [rows])
  const periodMonths = PERIODS.find(([k]) => k === period)?.[2] ?? null
  const chartRows = useMemo(() => filterByPeriod(ascRows, periodMonths), [ascRows, periodMonths])
  const hasSeg = rows.some((r) => PARTS.some((p) => r[`${p.key}_muscle`] != null || r[`${p.key}_fat`] != null))

  const cardCls = 'bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4'
  const chipCls = (active) =>
    `rounded-full px-3 py-1 text-xs font-bold ${active ? 'text-white shadow-sm' : 'text-slate-500'}`

  return (
    <Layout>
      <BackToBrowse />
      <div className={cardCls}>
        <span className="ribbon text-sm mb-3">InBodyを記録</span>
        <form onSubmit={submit} className="grid grid-cols-2 gap-2 text-sm">
          <label className="block col-span-2">
            <span className="text-xs text-slate-400 font-bold">日付</span>
            <input type="date" className="w-full min-w-0 bg-white border border-black/10 rounded-2xl px-3 py-2 text-left" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          {MAIN_FIELDS.map((f) => (
            <label key={f.key} className="block min-w-0">
              <span className="text-xs text-slate-400 font-bold">{f.label}</span>
              <input
                className="w-full border rounded-2xl px-3 py-2"
                inputMode="decimal"
                value={values[f.key] ?? ''}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              />
            </label>
          ))}
          <button
            type="button"
            onClick={() => setShowSeg((v) => !v)}
            className="col-span-2 text-left text-sm font-bold py-1"
            style={{ color: ACCENT }}
          >
            部位別を入力（任意）{showSeg ? ' ▲' : ' ▼'}
          </button>
          {showSeg && (
            <>
              <div className="col-span-2 text-xs font-bold text-slate-400">部位別 筋肉量</div>
              {SEG_MUSCLE_FIELDS.map((f) => (
                <label key={f.key} className="block min-w-0">
                  <span className="text-xs text-slate-400 font-bold">{f.label}</span>
                  <input
                    className="w-full border rounded-2xl px-3 py-2"
                    inputMode="decimal"
                    value={values[f.key] ?? ''}
                    onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  />
                </label>
              ))}
              <div className="col-span-2 text-xs font-bold text-slate-400">部位別 体脂肪量</div>
              {SEG_FAT_FIELDS.map((f) => (
                <label key={f.key} className="block min-w-0">
                  <span className="text-xs text-slate-400 font-bold">{f.label}</span>
                  <input
                    className="w-full border rounded-2xl px-3 py-2"
                    inputMode="decimal"
                    value={values[f.key] ?? ''}
                    onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  />
                </label>
              ))}
            </>
          )}
          <button type="submit" className="col-span-2 bg-gradient-to-r from-sleep-pink to-[#d7003f] text-white font-bold rounded-2xl py-2">保存する</button>
          {message && <p className="col-span-2 text-slate-600">{message}</p>}
        </form>
      </div>

      {rows.length >= 2 && (
        <div className={cardCls}>
          <div className="flex items-center justify-between mb-3">
            <span className="ribbon text-sm">推移グラフ</span>
            <div className="flex bg-black/5 rounded-full p-1">
              {PERIODS.map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setPeriod(key)}
                  className={chipCls(period === key)}
                  style={period === key ? { backgroundColor: ACCENT } : undefined}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 mb-3">
            {METRICS.map((m) => (
              <button
                key={m.key}
                onClick={() => setMetric(m)}
                className={chipCls(metric.key === m.key)}
                style={metric.key === m.key ? { backgroundColor: m.color } : { backgroundColor: 'rgba(0,0,0,0.05)' }}
              >
                {m.label}
              </button>
            ))}
          </div>
          <MetricChart rows={chartRows} metric={metric} />

          {hasSeg && (
            <>
              <div className="text-sm font-bold text-slate-500 mt-6 mb-2">部位別グラフ</div>
              <div className="flex flex-wrap gap-1.5 mb-3">
                {PARTS.map((p) => (
                  <button
                    key={p.key}
                    onClick={() => setPart(p)}
                    className={chipCls(part.key === p.key)}
                    style={part.key === p.key ? { backgroundColor: ACCENT } : { backgroundColor: 'rgba(0,0,0,0.05)' }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <SegmentChart rows={chartRows} part={part} />
            </>
          )}
        </div>
      )}

      <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4">
        <span className="ribbon text-sm mb-3">履歴（{rows.length}件）</span>
        <ul className="divide-y">
          {rows.map((r, i) => {
            const prev = rows[i + 1] // APIは新しい順なので、次が1つ前の記録
            const wDiff = prev ? fmtDiff(r.weight, prev.weight, 'kg') : null
            const bfDiff = prev ? fmtDiff(r.body_fat_percentage, prev.body_fat_percentage, '%') : null
            const smmDiff = prev ? fmtDiff(r.skeletal_muscle_mass, prev.skeletal_muscle_mass, 'kg') : null
            return (
              <li key={r.date} className="py-2 text-sm">
                <div className="flex items-center gap-2">
                  <span className="text-slate-400 w-24 shrink-0">{r.date}</span>
                  <span className="font-bold">{r.weight}kg</span>
                  <span className="text-slate-500">{r.body_fat_percentage}%</span>
                  <span className="text-slate-500 flex-1">骨格筋 {r.skeletal_muscle_mass}kg</span>
                  <button onClick={() => remove(r.date)} className="text-sleep-coral font-bold px-2">削除</button>
                </div>
                {prev && (
                  <div className="text-[11px] text-slate-400 mt-0.5 pl-24">
                    前回比 体重 {wDiff ?? '—'} ・ 体脂肪率 {bfDiff ?? '—'} ・ 骨格筋 {smmDiff ?? '—'}
                  </div>
                )}
                {PARTS.some((p) => r[`${p.key}_muscle`] != null || r[`${p.key}_fat`] != null) && (
                  <div className="text-[11px] text-slate-400 mt-0.5 pl-24">
                    部位別筋肉 {PARTS.map((p) => `${p.label}${r[`${p.key}_muscle`] ?? '—'}`).join(' / ')}
                    {'　'}体脂肪 {PARTS.map((p) => `${p.label}${r[`${p.key}_fat`] ?? '—'}`).join(' / ')}
                  </div>
                )}
              </li>
            )
          })}
          {rows.length === 0 && <li className="py-6 text-center text-slate-400">記録がありません</li>}
        </ul>
      </div>
    </Layout>
  )
}
