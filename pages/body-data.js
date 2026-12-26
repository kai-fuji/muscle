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
import { api, todayStr } from '../lib/client'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend)

const PERIODS = [
  ['1m', '1か月'],
  ['3m', '3か月'],
  ['all', '全期間'],
]

// 週あたりの変化ペース。直近7件の平均とその前（最大7件）の平均を比べ、
// ブロック中心日の間隔で週換算する。entries: [{t: 時刻ms, v: 値}] 古い順
function weeklyPace(entries) {
  if (entries.length < 8) return null
  const recent = entries.slice(-7)
  const prev = entries.slice(-14, -7)
  if (prev.length < 3) return null
  const mean = (a) => a.reduce((s, x) => s + x.v, 0) / a.length
  const center = (a) => a.reduce((s, x) => s + x.t, 0) / a.length
  const weeks = (center(recent) - center(prev)) / (7 * 24 * 3600 * 1000)
  if (weeks <= 0) return null
  return { rate: (mean(recent) - mean(prev)) / weeks, recentAvg: mean(recent), prevAvg: mean(prev) }
}

function leanMass(r) {
  if (r.weight == null || r.body_fat_percentage == null) return null
  return Math.round(Number(r.weight) * (1 - Number(r.body_fat_percentage) / 100) * 100) / 100
}

// 7日（7件）移動平均。null の点は null のまま返す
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

// 測定機器の切り替えマーカー（2026-12-25から家庭用エレコム測定に一本化）。
// 体脂肪率は機器で推定値がずれるため、段差の位置が分かるよう縦線を引く。
const DEVICE_SWITCH_DATE = '2026-12-25'
const deviceSwitchPlugin = {
  id: 'deviceSwitch',
  afterDatasetsDraw(chart, args, opts) {
    if (!opts || opts.index == null || opts.index < 0) return
    // Chart.js v4 では getPixelForIndex が廃止されている。カテゴリ軸では
    // データのインデックスそのものが値なので getPixelForValue(index) で位置が取れる
    // （getPixelForTick は間引き後の目盛り番号用なので使えない）
    const x = chart.scales.x.getPixelForValue(opts.index)
    if (x == null || Number.isNaN(x)) return
    const { top, bottom } = chart.chartArea
    const ctx = chart.ctx
    ctx.save()
    ctx.strokeStyle = 'rgba(88,86,214,0.55)'
    ctx.lineWidth = 1.5
    ctx.setLineDash([4, 3])
    ctx.beginPath()
    ctx.moveTo(x, top)
    ctx.lineTo(x, bottom)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = '#5856d6'
    ctx.font = 'bold 9px sans-serif'
    // 右端に寄りすぎたら左側に描いてラベルの切れを防ぐ
    const text = '12/25〜エレコム'
    const w = ctx.measureText(text).width
    const tx = x + 3 + w > chart.chartArea.right ? x - 3 - w : x + 3
    ctx.fillText(text, tx, top + 10)
    ctx.restore()
  },
}

function SeriesChart({ rows, field, unit, lightColor, mainColor, label, showDeviceSwitch = false }) {
  const data = useMemo(() => {
    const values = rows.map((r) => (r[field] == null ? null : Number(r[field])))
    const ma = movingAverage(values)
    return {
      labels: rows.map((r) => r.date.slice(5).replace('-', '/')),
      datasets: [
        {
          label: '実測値',
          data: values,
          borderColor: lightColor,
          backgroundColor: lightColor,
          borderWidth: 1.5,
          pointRadius: 2,
          tension: 0.2,
          spanGaps: true,
        },
        {
          label: '移動平均（7日）',
          data: ma,
          borderColor: mainColor,
          backgroundColor: mainColor,
          borderWidth: 3,
          pointRadius: 0,
          tension: 0.3,
          spanGaps: true,
        },
      ],
    }
  }, [rows, field, lightColor, mainColor])

  const options = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      // アニメーションを切って即時表示にし、touchmove を外して
      // グラフの上からでもページをスクロールできるようにする（反応の鈍さ対策）
      animation: false,
      events: ['mousemove', 'mouseout', 'click', 'touchstart'],
      interaction: { mode: 'index', intersect: false },
      plugins: {
        deviceSwitch: {
          // 切り替え日以降の最初の記録の位置に線を引く（表示範囲外なら描かない）
          index: showDeviceSwitch ? rows.findIndex((r) => r.date >= DEVICE_SWITCH_DATE) : -1,
        },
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
    }),
    [label, unit, rows, showDeviceSwitch]
  )

  const values = rows.map((r) => r[field]).filter((v) => v != null)
  const first = values[0]
  const last = values[values.length - 1]
  const diff = first != null && last != null ? Math.round((last - first) * 10) / 10 : null

  return (
    <div>
      <div className="h-52">
        <Line data={data} options={options} plugins={[deviceSwitchPlugin]} />
      </div>
      {first != null && (
        <div className="flex justify-between text-sm mt-2">
          <span className="text-slate-400">開始 <span className="font-bold text-slate-600">{first}{unit}</span></span>
          <span className="text-slate-400">最新 <span className="font-bold text-slate-600">{last}{unit}</span></span>
          <span className="text-slate-400">
            変化{' '}
            <span className="font-bold" style={{ color: mainColor }}>
              {diff > 0 ? '+' : ''}{diff}{unit}
            </span>
          </span>
        </div>
      )}
    </div>
  )
}

export default function BodyData() {
  const [rows, setRows] = useState([])
  const [waistRows, setWaistRows] = useState([])
  const [elecomRows, setElecomRows] = useState([])
  const [date, setDate] = useState(todayStr())
  const [weight, setWeight] = useState('')
  const [fat, setFat] = useState('')
  const [waist, setWaist] = useState('')
  const [message, setMessage] = useState('')
  const [editing, setEditing] = useState(null)
  const [showAll, setShowAll] = useState(false)
  const [showManual, setShowManual] = useState(false)
  const [period, setPeriod] = useState('3m')

  const load = useCallback(async () => {
    const [res, wres, eres] = await Promise.all([
      api('/api/body-data'),
      api(`/api/waist?from=2000-01-01&to=${todayStr()}`),
      api('/api/elecom'),
    ])
    if (res.ok) setRows(await res.json())
    if (wres.ok) setWaistRows(await wres.json())
    if (eres.ok) setElecomRows(await eres.json())
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function submit(e) {
    e.preventDefault()
    setMessage('')
    let saved = false
    if (weight !== '' || fat !== '') {
      const res = await api('/api/body-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, weight, body_fat_percentage: fat }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        setMessage(d.error || '保存に失敗しました')
        return
      }
      saved = true
    }
    if (waist !== '') {
      const res = await api('/api/waist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, waist_cm: waist }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        setMessage(d.error || 'ウエストの保存に失敗しました')
        return
      }
      saved = true
    }
    if (saved) {
      setMessage('保存しました')
      setWeight('')
      setFat('')
      setWaist('')
      setEditing(null)
      load()
    }
  }

  async function removeWaist(d) {
    if (!confirm(`${d} のウエスト記録を削除しますか？`)) return
    const res = await api(`/api/waist?date=${d}`, { method: 'DELETE' })
    if (res.ok) load()
  }

  async function remove(d) {
    if (!confirm(`${d} の記録を削除しますか？`)) return
    const res = await api(`/api/body-data?date=${d}`, { method: 'DELETE' })
    if (res.ok) load()
  }

  function startEditBody(r) {
    setDate(r.date)
    setWeight(r.weight != null ? String(r.weight) : '')
    setFat(r.body_fat_percentage != null ? String(r.body_fat_percentage) : '')
    const w = waistRows.find((x) => x.date === r.date)
    setWaist(w ? String(w.waist_cm) : '')
    setEditing(r.date)
    setShowManual(true)
    setMessage('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function startEditWaist(r) {
    setDate(r.date)
    setWaist(String(r.waist_cm))
    const b = rows.find((x) => x.date === r.date)
    setWeight(b && b.weight != null ? String(b.weight) : '')
    setFat(b && b.body_fat_percentage != null ? String(b.body_fat_percentage) : '')
    setEditing(r.date)
    setMessage('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function cancelEdit() {
    setEditing(null)
    setWeight('')
    setFat('')
    setWaist('')
    setDate(todayStr())
  }

  const chartRows = useMemo(() => {
    const asc = [...rows].reverse()
    if (period === 'all' || asc.length === 0) return asc
    const latest = asc[asc.length - 1].date
    const d = new Date(`${latest}T00:00:00`)
    d.setMonth(d.getMonth() - (period === '1m' ? 1 : 3))
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    const cutoff = `${y}-${m}-${day}`
    return asc.filter((r) => r.date >= cutoff)
  }, [rows, period])

  const chartRowsLbm = useMemo(
    () => chartRows.map((r) => ({ ...r, lbm: leanMass(r) })),
    [chartRows]
  )

  const pace = useMemo(() => {
    const asc = [...rows].reverse()
    const mk = (pick) =>
      asc
        .map((r) => {
          const v = pick(r)
          return v == null ? null : { t: new Date(`${r.date}T00:00:00`).getTime(), v: Number(v) }
        })
        .filter(Boolean)
    const waistEntries = waistRows.map((r) => ({
      t: new Date(`${r.date}T00:00:00`).getTime(),
      v: Number(r.waist_cm),
    }))
    return {
      weight: weeklyPace(mk((r) => r.weight)),
      fat: weeklyPace(mk((r) => r.body_fat_percentage)),
      lbm: weeklyPace(mk((r) => leanMass(r))),
      waist: weeklyPace(waistEntries),
    }
  }, [rows, waistRows])

  const waistChartRows = useMemo(() => {
    if (period === 'all' || chartRows.length === 0) return waistRows
    const cutoff = chartRows[0].date
    return waistRows.filter((r) => r.date >= cutoff)
  }, [waistRows, chartRows, period])

  // 部位別筋肉量は朝測定（12時前）のみで推移を見る。夜測定は水分条件が違うため混ぜない
  const segmentRows = useMemo(() => {
    const morning = elecomRows
      .filter((r) => Number(String(r.measured_at).slice(11, 13)) < 12)
      .map((r) => ({ ...r, date: String(r.measured_at).slice(0, 10) }))
      .sort((a, b) => (a.measured_at < b.measured_at ? -1 : 1))
    if (period === 'all' || chartRows.length === 0) return morning
    const cutoff = chartRows[0].date
    return morning.filter((r) => r.date >= cutoff)
  }, [elecomRows, chartRows, period])

  const visible = showAll ? rows : rows.slice(0, 30)
  const cardCls = 'bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4'

  return (
    <Layout>
      <div className={cardCls}>
        <span className="ribbon text-sm mb-3">身体データを記録</span>
        <form onSubmit={submit} className="text-sm">
          <label className="block mb-2">
            <span className="text-xs text-slate-400 font-bold">日付</span>
            <input type="date" className="w-full min-w-0 bg-white border border-black/10 rounded-2xl px-3 py-2 text-left" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="block">
            <span className="text-xs text-slate-400 font-bold">ウエスト cm</span>
            <input className="w-full border rounded-2xl px-3 py-2" placeholder="67.2" inputMode="decimal" value={waist} onChange={(e) => setWaist(e.target.value)} />
          </label>
          <p className="text-xs text-slate-400 mt-2">体重・体脂肪率はエレコムから自動で入ります。ウエストは朝・トイレの後、へその高さで測るのがおすすめです。</p>
          <button
            type="button"
            onClick={() => setShowManual((v) => !v)}
            className="mt-3 text-sm font-bold text-sleep-purple"
          >
            {showManual ? '▾ 体重・体脂肪率を手動で入れる' : '▸ 体重・体脂肪率を手動で入れる'}
          </button>
          {showManual && (
            <div className="grid grid-cols-2 gap-2 mt-2">
              <label className="block min-w-0">
                <span className="text-xs text-slate-400 font-bold">体重 kg</span>
                <input className="w-full border rounded-2xl px-2 py-2" placeholder="60.0" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} />
              </label>
              <label className="block min-w-0">
                <span className="text-xs text-slate-400 font-bold">体脂肪率 %</span>
                <input className="w-full border rounded-2xl px-2 py-2" placeholder="12.5" inputMode="decimal" value={fat} onChange={(e) => setFat(e.target.value)} />
              </label>
            </div>
          )}
          {editing && (
            <p className="mt-3 text-sm font-bold text-sleep-purple">
              {editing} の記録を編集中（保存で上書きされます）
              <button type="button" onClick={cancelEdit} className="ml-2 text-slate-400 font-bold">キャンセル</button>
            </p>
          )}
          <button type="submit" className="w-full mt-3 bg-gradient-to-r from-sleep-purple to-[#7d2ae8] text-white font-bold rounded-2xl py-2">保存する</button>
          {message && <p className="mt-2 text-slate-600">{message}</p>}
        </form>
      </div>

      {(pace.weight || pace.fat || pace.lbm || pace.waist) && (
        <div className={cardCls}>
          <span className="ribbon text-sm mb-3">変化のペース（週あたり）</span>
          <div className="space-y-2.5">
            {[
              ['体重', pace.weight, 'kg', '#af52de'],
              ['体脂肪率', pace.fat, '%', '#ff2d55'],
              ['除脂肪体重', pace.lbm, 'kg', '#32ade6'],
              ['ウエスト', pace.waist, 'cm', '#ff9500'],
            ].map(([label, p, unit, color]) =>
              p ? (
                <div key={label} className="flex items-baseline justify-between">
                  <span className="font-bold text-slate-500 text-sm">{label}</span>
                  <span className="text-right">
                    <span className="text-xl font-extrabold" style={{ color }}>
                      {p.rate > 0 ? '+' : ''}{p.rate.toFixed(2)}
                      <span className="text-sm font-bold"> {unit}/週</span>
                    </span>
                    <span className="block text-xs text-slate-400">
                      平均 {Math.round(p.recentAvg * 10) / 10}{unit}（前 {Math.round(p.prevAvg * 10) / 10}{unit}）
                    </span>
                  </span>
                </div>
              ) : null
            )}
          </div>
          <p className="text-xs text-slate-400 mt-3">直近7日間の平均と、その前7日間の平均を比べて週あたりに換算しています。</p>
        </div>
      )}

      {rows.length >= 2 && (
        <div className={cardCls}>
          <div className="flex items-center justify-between mb-3">
            <span className="ribbon text-sm">推移グラフ</span>
            <div className="flex bg-black/5 rounded-full p-1">
              {PERIODS.map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setPeriod(key)}
                  className={`rounded-full px-3 py-1 text-xs font-bold ${period === key ? 'bg-sleep-purple text-white shadow-sm' : 'text-slate-500'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="text-sm font-bold text-slate-500 mb-1">体重</div>
          <SeriesChart rows={chartRows} field="weight" unit="kg" label="体重" lightColor="#d3a6f2" mainColor="#af52de" showDeviceSwitch />
          <div className="text-sm font-bold text-slate-500 mt-5 mb-1">体脂肪率</div>
          <SeriesChart rows={chartRows} field="body_fat_percentage" unit="%" label="体脂肪率" lightColor="#ffb3c2" mainColor="#ff2d55" showDeviceSwitch />
          <p className="text-xs text-slate-400 mt-2">2026-12-25から家庭用エレコム測定に切り替え。体脂肪率は機器の推定式で段差が出ます（エレコムは業務用InBodyより約+4.7ポイント高め）。</p>
          <div className="text-sm font-bold text-slate-500 mt-5 mb-1">除脂肪体重</div>
          <SeriesChart rows={chartRowsLbm} field="lbm" unit="kg" label="除脂肪体重" lightColor="#a8e2fa" mainColor="#32ade6" />
          <p className="text-xs text-slate-400 mt-2">除脂肪体重 = 体重 ×（1 − 体脂肪率）で計算しています。</p>
          {waistRows.length > 0 && (
            <>
              <div className="text-sm font-bold text-slate-500 mt-5 mb-1">ウエスト</div>
              <SeriesChart rows={waistChartRows} field="waist_cm" unit="cm" label="ウエスト" lightColor="#ffd08a" mainColor="#ff9500" />
              <ul className="divide-y mt-2">
                {[...waistRows].reverse().slice(0, 10).map((r) => (
                  <li key={r.date} className="py-1.5 flex items-center gap-2 text-sm">
                    <span className="text-slate-400 w-24">{r.date}</span>
                    <span className="font-bold flex-1">{r.waist_cm} cm</span>
                    <button onClick={() => startEditWaist(r)} className="text-sleep-purple font-bold px-2">編集</button>
                    <button onClick={() => removeWaist(r.date)} className="text-sleep-coral font-bold px-2">削除</button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {segmentRows.length > 0 && (
            <>
              <div className="text-sm font-bold text-slate-500 mt-5 mb-1">部位別筋肉量（エレコム朝測定）</div>
              {[
                ['right_arm_muscle', '右腕', '#ff9500', '#ffd08a'],
                ['left_arm_muscle', '左腕', '#ffcc00', '#ffe699'],
                ['trunk_muscle', '体幹', '#34c759', '#a8e6b8'],
                ['right_leg_muscle', '右脚', '#007aff', '#a8d4fa'],
                ['left_leg_muscle', '左脚', '#5856d6', '#c2c1f2'],
              ].map(([field, label, mainColor, lightColor]) => (
                <div key={field}>
                  <div className="text-sm font-bold text-slate-500 mt-4 mb-1">{label}</div>
                  <SeriesChart rows={segmentRows} field={field} unit="kg" label={`${label}筋肉量`} lightColor={lightColor} mainColor={mainColor} />
                </div>
              ))}
              <p className="text-xs text-slate-400 mt-2">朝測定のみ表示。部位ごとに縦軸の範囲が違います。</p>
            </>
          )}
        </div>
      )}

      <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4">
        <span className="ribbon text-sm mb-3">履歴（{rows.length}件）</span>
        <ul className="divide-y">
          {visible.map((r) => (
            <li key={r.date} className="py-2 flex items-center gap-2 text-sm">
              <span className="text-slate-400 w-24">{r.date}</span>
              <span className="font-bold flex-1">{r.weight} kg</span>
              <span className="text-slate-500">{r.body_fat_percentage != null ? `${r.body_fat_percentage}%` : '—'}</span>
              <button onClick={() => startEditBody(r)} className="text-sleep-purple font-bold px-2">編集</button>
              <button onClick={() => remove(r.date)} className="text-sleep-coral font-bold px-2">削除</button>
            </li>
          ))}
          {rows.length === 0 && <li className="py-6 text-center text-slate-400">記録がありません</li>}
        </ul>
        {rows.length > 30 && (
          <button onClick={() => setShowAll((v) => !v)} className="w-full mt-2 text-sleep-purple font-bold text-sm py-2">
            {showAll ? '一部だけ表示に戻す' : `あと${rows.length - 30}件を表示`}
          </button>
        )}
      </div>
    </Layout>
  )
}
