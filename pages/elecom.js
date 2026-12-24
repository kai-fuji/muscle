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

// エレコム画面のアクセント（InBodyはピンク、こちらはインディゴで区別）
const ACCENT = '#5856d6'
const CACHE_KEY = 'mv3-elecom-v1'
const CONVERT_KEY = 'mv3-elecom-converted-v1'
// 2026-12-24 の業務用InBody同日・同条件比較から算出した換算係数。
// 保存は生値のまま、換算は表示側だけで行う。
// 体脂肪率は約+4.7ポイント高め、骨格筋量は低めに出る（全身×1.19、部位別は下記）。
// 体幹は定義が違う（InBodyは内臓・水分含む除脂肪量、エレコムは骨格筋のみ）ため換算しない。
const INBODY_BF_OFFSET = 4.7
const INBODY_SMM_FACTOR = 1.19
const INBODY_SEG_FACTORS = {
  right_arm_muscle: 1.13,
  left_arm_muscle: 1.2,
  right_leg_muscle: 1.09,
  left_leg_muscle: 1.12,
}

const round1 = (v) => Math.round(v * 10) / 10
const round2 = (v) => Math.round(v * 100) / 100

// 1行分をインボディー換算値に変換する（体重・基礎代謝・内臓脂肪レベル等はそのまま）
function convertRow(r) {
  const out = { ...r }
  if (r.body_fat_percentage != null) {
    out.body_fat_percentage = round1(Math.max(0.1, Number(r.body_fat_percentage) - INBODY_BF_OFFSET))
    if (r.weight != null) {
      out.body_fat_mass = round2((Number(r.weight) * out.body_fat_percentage) / 100)
    }
  }
  if (r.skeletal_muscle_mass != null) {
    out.skeletal_muscle_mass = round2(Number(r.skeletal_muscle_mass) * INBODY_SMM_FACTOR)
    if (r.weight != null && Number(r.weight) > 0) {
      out.skeletal_muscle_rate = round1((out.skeletal_muscle_mass / Number(r.weight)) * 100)
    }
  }
  for (const [key, factor] of Object.entries(INBODY_SEG_FACTORS)) {
    if (r[key] != null) out[key] = round2(Number(r[key]) * factor)
  }
  return out
}

const MAIN_FIELDS = [
  { key: 'weight', label: '体重 kg' },
  { key: 'body_fat_percentage', label: '体脂肪率 %' },
  { key: 'skeletal_muscle_mass', label: '骨格筋量 kg' },
  { key: 'skeletal_muscle_rate', label: '骨格筋率 %' },
  { key: 'body_fat_mass', label: '体脂肪量 kg' },
  { key: 'basal_metabolic_rate', label: '基礎代謝 kcal' },
  { key: 'visceral_fat_level', label: '内臓脂肪レベル' },
  { key: 'ffmi', label: 'FFMI' },
  { key: 'bone_mass', label: '骨量 kg' },
  { key: 'subcutaneous_fat_rate', label: '皮下脂肪率 %' },
  { key: 'bmi', label: 'BMI' },
]

const PARTS = [
  { key: 'right_arm', label: '右腕' },
  { key: 'left_arm', label: '左腕' },
  { key: 'trunk', label: '体幹' },
  { key: 'right_leg', label: '右脚' },
  { key: 'left_leg', label: '左脚' },
]

const SEG_MUSCLE_FIELDS = PARTS.map((p) => ({ key: `${p.key}_muscle`, label: `${p.label} 骨格筋量 kg` }))
const SEG_FAT_FIELDS = PARTS.map((p) => ({ key: `${p.key}_fat`, label: `${p.label} 体脂肪量 kg` }))

const METRICS = [
  { key: 'body_fat_percentage', label: '体脂肪率', unit: '%', color: '#ff9500', light: '#ffd08a' },
  { key: 'weight', label: '体重', unit: 'kg', color: ACCENT, light: '#b9b8f2' },
  { key: 'skeletal_muscle_mass', label: '骨格筋量', unit: 'kg', color: '#34c759', light: '#a8e6b8' },
  { key: 'body_fat_mass', label: '体脂肪量', unit: 'kg', color: '#af52de', light: '#dcb3f2' },
]

const PERIODS = [
  ['1m', '1か月', 1],
  ['3m', '3か月', 3],
  ['6m', '6か月', 6],
  ['all', '全期間', null],
]

const MODES = [
  ['normal', '普通モード'],
  ['macho', 'マッチョモード'],
]

// 期間で絞る（rows は古い順）。基準は最新の記録日
function filterByPeriod(ascRows, months) {
  if (!months || ascRows.length === 0) return ascRows
  const latest = ascRows[ascRows.length - 1].measured_at.slice(0, 10)
  const d = new Date(`${latest}T00:00:00`)
  d.setMonth(d.getMonth() - months)
  const cutoff = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return ascRows.filter((r) => r.measured_at.slice(0, 10) >= cutoff)
}

// 7件移動平均。null の点は null のまま返す（身体データ画面と同じ方式）
function movingAverage(values, window = 7) {
  return values.map((v, i) => {
    if (v == null) return null
    const slice = []
    for (let j = Math.max(0, i - window + 1); j <= i; j++) {
      if (values[j] != null) slice.push(values[j])
    }
    if (slice.length === 0) return null
    return Math.round((slice.reduce((s, x) => s + x, 0) / slice.length) * 100) / 100
  })
}

function chartOptions(label, unit) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    // アニメーションを切って即時表示。グラフ上からでもページをスクロールできるようにする
    animation: false,
    events: ['mousemove', 'mouseout', 'click', 'touchstart'],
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

function dateLabel(r) {
  return r.measured_at.slice(5, 10).replace('-', '/')
}

function MetricChart({ rows, metric }) {
  const data = useMemo(() => {
    const values = rows.map((r) => (r[metric.key] == null ? null : Number(r[metric.key])))
    return {
      labels: rows.map(dateLabel),
      datasets: [
        {
          label: `${metric.label} 実測値`,
          data: values,
          borderColor: metric.light,
          backgroundColor: metric.light,
          borderWidth: 1.5,
          pointRadius: 2.5,
          tension: 0.2,
          spanGaps: true,
        },
        {
          label: '移動平均（7件）',
          data: movingAverage(values),
          borderColor: metric.color,
          backgroundColor: metric.color,
          borderWidth: 3,
          pointRadius: 0,
          tension: 0.3,
          spanGaps: true,
        },
      ],
    }
  }, [rows, metric])
  const options = useMemo(() => chartOptions(metric.label, metric.unit), [metric])
  return (
    <div className="h-52">
      <Line data={data} options={options} />
    </div>
  )
}

function SegmentChart({ rows, part }) {
  const data = useMemo(() => {
    const muscle = rows.map((r) => (r[`${part.key}_muscle`] == null ? null : Number(r[`${part.key}_muscle`])))
    const fat = rows.map((r) => (r[`${part.key}_fat`] == null ? null : Number(r[`${part.key}_fat`])))
    return {
      labels: rows.map(dateLabel),
      datasets: [
        {
          label: `${part.label} 骨格筋量 実測値`,
          data: muscle,
          borderColor: '#a8e6b8',
          backgroundColor: '#a8e6b8',
          borderWidth: 1.5,
          pointRadius: 2.5,
          tension: 0.2,
          spanGaps: true,
        },
        {
          label: `${part.label} 骨格筋量 移動平均（7件）`,
          data: movingAverage(muscle),
          borderColor: '#34c759',
          backgroundColor: '#34c759',
          borderWidth: 3,
          pointRadius: 0,
          tension: 0.3,
          spanGaps: true,
        },
        {
          label: `${part.label} 体脂肪量`,
          data: fat,
          borderColor: '#ff9500',
          backgroundColor: '#ff9500',
          borderWidth: 2,
          pointRadius: 2.5,
          tension: 0.2,
          spanGaps: true,
        },
      ],
    }
  }, [rows, part])
  const options = useMemo(() => chartOptions(`${part.label} 骨格筋量・体脂肪量`, 'kg'), [part])
  return (
    <div className="h-52">
      <Line data={data} options={options} />
    </div>
  )
}

function fmtDiff(cur, prev, unit) {
  if (cur == null || prev == null) return null
  const d = Math.round((Number(cur) - Number(prev)) * 100) / 100
  if (d === 0) return `±0${unit}`
  return `${d > 0 ? '+' : ''}${d}${unit}`
}

function nowLocalInput() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${todayStr()}T${p(d.getHours())}:${p(d.getMinutes())}`
}

export default function Elecom() {
  const [rows, setRows] = useState([])
  const [measuredAt, setMeasuredAt] = useState(nowLocalInput())
  const [mode, setMode] = useState('normal')
  const [values, setValues] = useState({})
  const [memo, setMemo] = useState('')
  const [message, setMessage] = useState('')
  const [showSeg, setShowSeg] = useState(false)
  const [metric, setMetric] = useState(METRICS[0])
  const [period, setPeriod] = useState('all')
  const [part, setPart] = useState(PARTS[0])
  // インボディー換算表示のON/OFF（デフォルト生値、選択は端末に保存）
  const [converted, setConverted] = useState(false)

  function changeConverted(v) {
    setConverted(v)
    try {
      localStorage.setItem(CONVERT_KEY, v ? '1' : '0')
    } catch {}
  }

  const load = useCallback(async () => {
    const res = await api('/api/elecom')
    if (res.ok) {
      const data = await res.json()
      setRows(data)
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(data))
      } catch {}
    }
  }, [])

  useEffect(() => {
    // キャッシュを即時表示して、裏で最新に差し替える
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')
      if (Array.isArray(cached)) setRows(cached)
      if (localStorage.getItem(CONVERT_KEY) === '1') setConverted(true)
    } catch {}
    load()
  }, [load])

  async function submit(e) {
    e.preventDefault()
    setMessage('')
    const res = await api('/api/elecom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        measured_at: measuredAt.replace('T', ' '),
        mode,
        ...values,
        memo,
      }),
    })
    if (res.ok) {
      setMessage('保存しました')
      setValues({})
      setMemo('')
      load()
    } else {
      const d = await res.json().catch(() => ({}))
      setMessage(d.error || '保存に失敗しました')
    }
  }

  async function remove(r) {
    if (!confirm(`${r.measured_at} のエレコム記録を削除しますか？`)) return
    const res = await api(`/api/elecom?id=${r.id}`, { method: 'DELETE' })
    if (res.ok) load()
  }

  // 表示用データ。換算ONのときだけ表示値を換算し、保存データ（rows）は生値のまま
  const displayRows = useMemo(() => (converted ? rows.map(convertRow) : rows), [rows, converted])
  // APIは新しい順で返す。グラフ用に古い順へ
  const ascRows = useMemo(() => [...displayRows].reverse(), [displayRows])
  const periodMonths = PERIODS.find(([k]) => k === period)?.[2] ?? null
  const chartRows = useMemo(() => filterByPeriod(ascRows, periodMonths), [ascRows, periodMonths])
  const hasSeg = rows.some((r) => PARTS.some((p) => r[`${p.key}_muscle`] != null || r[`${p.key}_fat`] != null))
  const latest = displayRows[0]
  // 生値表示のときだけ、最新カードに換算の目安を小さく添える
  const latestBfConverted =
    !converted && latest && latest.body_fat_percentage != null
      ? Math.round((Number(latest.body_fat_percentage) - INBODY_BF_OFFSET) * 10) / 10
      : null

  const cardCls = 'bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4'
  const chipCls = (active) =>
    `rounded-full px-3 py-1 text-xs font-bold ${active ? 'text-white shadow-sm' : 'text-slate-500'}`

  return (
    <Layout>
      <BackToBrowse />

      <div className={cardCls}>
        <div className="flex bg-black/5 rounded-full p-1">
          {[
            [false, '生値'],
            [true, 'インボディー換算'],
          ].map(([v, label]) => (
            <button
              key={label}
              type="button"
              onClick={() => changeConverted(v)}
              className={`flex-1 ${chipCls(converted === v)}`}
              style={converted === v ? { backgroundColor: ACCENT } : undefined}
            >
              {label}
            </button>
          ))}
        </div>
        {converted && (
          <p className="text-[11px] text-slate-400 mt-2">
            インボディー換算値（2026-12-24 業務用InBody比較基準）で表示中。体脂肪率−{INBODY_BF_OFFSET}
            ポイント、骨格筋量×{INBODY_SMM_FACTOR}。体幹は定義違いのため換算なし（生値）。
          </p>
        )}
      </div>

      {latest && (
        <div className={cardCls}>
          <div className="flex items-baseline justify-between mb-2">
            <span className="ribbon text-sm">最新測定{converted ? '（インボディー換算）' : ''}</span>
            <span className="text-xs text-slate-400">
              {latest.measured_at}・{latest.mode === 'macho' ? 'マッチョモード' : '普通モード'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div>
              <div className="text-[11px] text-slate-400 font-bold">体重</div>
              <div className="text-xl font-extrabold text-[#1c1c1e]">
                {latest.weight ?? '—'}
                <span className="text-xs font-bold text-slate-400"> kg</span>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400 font-bold">体脂肪率</div>
              <div className="text-xl font-extrabold" style={{ color: '#ff9500' }}>
                {latest.body_fat_percentage ?? '—'}
                <span className="text-xs font-bold text-slate-400"> %</span>
              </div>
              {latestBfConverted != null && (
                <div className="text-[10px] text-slate-400">InBody換算 約{latestBfConverted}%</div>
              )}
            </div>
            <div>
              <div className="text-[11px] text-slate-400 font-bold">骨格筋量</div>
              <div className="text-xl font-extrabold text-[#34c759]">
                {latest.skeletal_muscle_mass ?? '—'}
                <span className="text-xs font-bold text-slate-400"> kg</span>
              </div>
            </div>
          </div>
          {PARTS.some((p) => latest[`${p.key}_muscle`] != null) && (
            <div className="mt-3 pt-3 border-t border-black/5">
              <div className="text-[11px] text-slate-400 font-bold mb-1.5">部位別骨格筋量（kg）</div>
              <div className="grid grid-cols-5 gap-1 text-center">
                {PARTS.map((p) => (
                  <div key={p.key}>
                    <div className="text-[11px] text-slate-400">{p.label}</div>
                    <div className="text-sm font-bold text-[#1c1c1e]">{latest[`${p.key}_muscle`] ?? '—'}</div>
                  </div>
                ))}
              </div>
              {converted && (
                <p className="text-[10px] text-slate-400 mt-1.5">体幹は定義違いのため換算なし（生値）</p>
              )}
            </div>
          )}
        </div>
      )}

      <div className={cardCls}>
        <span className="ribbon text-sm mb-3">エレコムを記録</span>
        {converted && (
          <p className="text-[11px] text-slate-400 mb-2">入力はエレコム表示の生値で（換算は表示だけ）</p>
        )}
        <form onSubmit={submit} className="grid grid-cols-2 gap-2 text-sm">
          <label className="block col-span-2">
            <span className="text-xs text-slate-400 font-bold">測定日時</span>
            <input
              type="datetime-local"
              className="w-full min-w-0 bg-white border border-black/10 rounded-2xl px-3 py-2 text-left"
              value={measuredAt}
              onChange={(e) => setMeasuredAt(e.target.value)}
            />
          </label>
          <div className="col-span-2 flex bg-black/5 rounded-full p-1">
            {MODES.map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setMode(key)}
                className={`flex-1 ${chipCls(mode === key)}`}
                style={mode === key ? { backgroundColor: ACCENT } : undefined}
              >
                {label}
              </button>
            ))}
          </div>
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
              <div className="col-span-2 text-xs font-bold text-slate-400">部位別 骨格筋量</div>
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
          <label className="block col-span-2">
            <span className="text-xs text-slate-400 font-bold">メモ（任意）</span>
            <input
              className="w-full border rounded-2xl px-3 py-2"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
            />
          </label>
          <button
            type="submit"
            className="col-span-2 text-white font-bold rounded-2xl py-2"
            style={{ background: `linear-gradient(to right, ${ACCENT}, #3634a3)` }}
          >
            保存する
          </button>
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
          {converted ? (
            <p className="text-[11px] text-slate-400 mt-2">
              インボディー換算値（2026-12-24比較基準）の推移。
            </p>
          ) : (
            metric.key === 'body_fat_percentage' && (
              <p className="text-[11px] text-slate-400 mt-2">
                生値の推移。業務用InBody換算は約−{INBODY_BF_OFFSET}ポイント（2026-12-24 同条件比較）。
              </p>
            )
          )}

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
              <p className="text-[11px] text-slate-400 mt-2">
                {converted
                  ? '腕・脚の骨格筋量はインボディー換算値。体幹は定義違いのため換算なし（生値）。部位別体脂肪量は生値。'
                  : '部位別の定義は業務用InBodyと異なるため、InBodyの部位別とは直接比べられません。'}
              </p>
            </>
          )}
        </div>
      )}

      <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4">
        <span className="ribbon text-sm mb-3">
          履歴（{rows.length}件）{converted ? '・インボディー換算値' : ''}
        </span>
        <ul className="divide-y">
          {displayRows.map((r, i) => {
            const prev = displayRows[i + 1] // APIは新しい順なので、次が1つ前の記録
            const wDiff = prev ? fmtDiff(r.weight, prev.weight, 'kg') : null
            const bfDiff = prev ? fmtDiff(r.body_fat_percentage, prev.body_fat_percentage, '%') : null
            const smmDiff = prev ? fmtDiff(r.skeletal_muscle_mass, prev.skeletal_muscle_mass, 'kg') : null
            return (
              <li key={r.id} className="py-2 text-sm">
                <div className="flex items-center gap-2">
                  <span className="text-slate-400 w-[104px] shrink-0">{r.measured_at.slice(5)}</span>
                  <span className="font-bold">{r.weight}kg</span>
                  <span className="text-slate-500">{r.body_fat_percentage}%</span>
                  <span className="text-slate-500 flex-1">骨格筋 {r.skeletal_muscle_mass}kg</span>
                  {r.mode === 'macho' && (
                    <span className="text-[10px] font-bold text-white rounded-full px-2 py-0.5" style={{ backgroundColor: ACCENT }}>
                      マッチョ
                    </span>
                  )}
                  <button onClick={() => remove(r)} className="text-sleep-coral font-bold px-2">削除</button>
                </div>
                {prev && (
                  <div className="text-[11px] text-slate-400 mt-0.5 pl-[104px]">
                    前回比 体重 {wDiff ?? '—'} ・ 体脂肪率 {bfDiff ?? '—'} ・ 骨格筋 {smmDiff ?? '—'}
                  </div>
                )}
                {PARTS.some((p) => r[`${p.key}_muscle`] != null || r[`${p.key}_fat`] != null) && (
                  <div className="text-[11px] text-slate-400 mt-0.5 pl-[104px]">
                    部位別骨格筋 {PARTS.map((p) => `${p.label}${r[`${p.key}_muscle`] ?? '—'}`).join(' / ')}
                    {'　'}体脂肪 {PARTS.map((p) => `${p.label}${r[`${p.key}_fat`] ?? '—'}`).join(' / ')}
                  </div>
                )}
                {r.memo && <div className="text-[11px] text-slate-400 mt-0.5 pl-[104px]">{r.memo}</div>}
              </li>
            )
          })}
          {rows.length === 0 && <li className="py-6 text-center text-slate-400">記録がありません</li>}
        </ul>
      </div>
    </Layout>
  )
}
