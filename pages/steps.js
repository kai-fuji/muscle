import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  BarController,
  LineController,
  Tooltip,
  Legend,
} from 'chart.js'
import { Chart } from 'react-chartjs-2'
import Layout from '../components/Layout'
import BackToBrowse from '../components/BackToBrowse'
import { api, todayStr } from '../lib/client'
import {
  migratePhaseSettings,
  saveGoalsSettings,
  linkedTarget,
  patternTarget,
  PATTERN_HIGH,
  avgStepsKindLabel,
  kcalPerStep,
  shiftDateStr,
  buildDailySeries,
  avgBodyInWindow,
  asOfRow,
  PHASE_LABEL,
} from '../lib/activity'

// 歩数・活動量ページ（メニュー配下）
// - Apple Health から同期した日次歩数の推移（横スクロールで過去に遡れる）
// - 推定消費カロリーの推移
// - 収支チェック: 推定消費と摂取の差分（理論上の減少）vs 実測の体重・体脂肪量の減少
// - 歩数連動の目標カロリー（内訳）と連動 ON/OFF（栄養画面の目標に反映）

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, BarController, LineController, Tooltip, Legend)

const GREEN = '#34c759'
const GREEN_DARK = '#248a3d'
const GREEN_LIGHT = '#a9dfb8'
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']
const cardCls = 'bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4'
const PERIODS = [
  ['30', '直近30日'],
  ['90', '直近90日'],
  ['all', '全期間'],
]
const BALANCE_WEEKS = [2, 4, 8]

function fmt(n) {
  return n == null ? '—' : Math.round(n).toLocaleString('ja-JP')
}

function fmtKg(n) {
  if (n == null) return '—'
  const v = Math.round(n * 10) / 10
  return `${v > 0 ? '+' : ''}${v} kg`
}

function dowLabel(dateStr) {
  const d = new Date(`${dateStr}T00:00:00`)
  return WEEKDAYS[d.getDay()]
}

function movingAverage(values, window = 7) {
  return values.map((v, i) => {
    if (v == null) return null
    const slice = []
    for (let j = Math.max(0, i - window + 1); j <= i; j++) {
      if (values[j] != null) slice.push(values[j])
    }
    if (slice.length === 0) return null
    return Math.round(slice.reduce((s, x) => s + x, 0) / slice.length)
  })
}

// 目標計算用の歩数平均（栄養画面と同じルール: 平日／休日を分け、前日までの14日から同じ区分の日を平均）
function avgStepsBefore(byDate, dateStr) {
  const isWeekendDow = (dow) => dow === 0 || dow === 6
  const targetIsWeekend = isWeekendDow(new Date(`${dateStr}T00:00:00`).getDay())
  const prev14 = []
  for (let i = 1; i <= 14; i++) {
    const ds = shiftDateStr(dateStr, -i)
    const s = byDate.get(ds)
    if (s != null) prev14.push({ steps: s, weekend: isWeekendDow(new Date(`${ds}T00:00:00`).getDay()) })
  }
  const sameKind = prev14.filter((x) => x.weekend === targetIsWeekend)
  if (sameKind.length >= 3) {
    return {
      avgSteps: Math.round(sameKind.reduce((a, b) => a + b.steps, 0) / sameKind.length),
      kind: targetIsWeekend ? 'weekend' : 'weekday',
    }
  }
  if (prev14.length >= 3) {
    return { avgSteps: Math.round(prev14.reduce((a, b) => a + b.steps, 0) / prev14.length), kind: 'all' }
  }
  return { avgSteps: null, kind: null }
}

export default function Steps() {
  const today = todayStr()
  const [days, setDays] = useState([])
  const [trainingDates, setTrainingDates] = useState(new Set())
  const [trainingKcalMap, setTrainingKcalMap] = useState({})
  const [bodyRows, setBodyRows] = useState([])
  const [inbodyRows, setInbodyRows] = useState([])
  const [intakeRows, setIntakeRows] = useState([])
  const [linked, setLinked] = useState(false)
  const [pattern, setPattern] = useState(false)
  const [phase, setPhase] = useState('bulk')
  const [loaded, setLoaded] = useState(false)
  const [period, setPeriod] = useState('30')
  const [weeks, setWeeks] = useState(4)
  const stepsScrollRef = useRef(null)

  useEffect(() => {
    const s = migratePhaseSettings()
    setLinked(!!s.linked)
    setPattern(!!s.pattern)
    if (s.phase && PHASE_LABEL[s.phase]) setPhase(s.phase)
    ;(async () => {
      try {
        const [bodyRes, inbodyRes, intakeRes] = await Promise.all([
          api('/api/body-data'),
          api('/api/inbody'),
          api(`/api/nutrition?from=${shiftDateStr(today, -70)}&to=${today}`),
        ])
        if (bodyRes.ok) setBodyRows(await bodyRes.json())
        if (inbodyRes.ok) setInbodyRows(await inbodyRes.json())
        if (intakeRes.ok) setIntakeRows(await intakeRes.json())
      } catch {}
      // 歩数は小分けに読む: まず直近100日を表示し、古い分は背景で100日ずつ遡ってマージする
      const mergeSteps = (data) => {
        if (!data) return
        setDays((prev) => {
          const map = new Map(prev.map((d) => [d.date, d]))
          for (const d of data.days || []) map.set(d.date, d)
          return [...map.values()].sort((a, b) => (a.date < b.date ? -1 : 1))
        })
        setTrainingDates((prev) => new Set([...prev, ...(data.training_dates || [])]))
        setTrainingKcalMap((prev) => ({ ...prev, ...(data.training_kcal || {}) }))
      }
      try {
        const first = await api(`/api/steps?from=${shiftDateStr(today, -99)}&to=${today}`)
        if (first.ok) mergeSteps(await first.json())
      } catch {}
      setLoaded(true)
      let end = shiftDateStr(today, -100)
      for (let i = 0; i < 3; i++) {
        try {
          const r = await api(`/api/steps?from=${shiftDateStr(end, -99)}&to=${end}`)
          if (r.ok) mergeSteps(await r.json())
        } catch {}
        end = shiftDateStr(end, -100)
      }
    })()
  }, [today])

  function toggleLinked(v) {
    setLinked(v)
    saveGoalsSettings({ linked: v })
  }

  function togglePattern(v) {
    setPattern(v)
    saveGoalsSettings({ pattern: v })
  }

  const series = useMemo(
    () => buildDailySeries(days, trainingDates, bodyRows, inbodyRows, trainingKcalMap),
    [days, trainingDates, bodyRows, inbodyRows, trainingKcalMap]
  )

  // 今日の目標（栄養画面と同じ計算）
  const targetInfo = useMemo(() => {
    const byDate = new Map(days.map((d) => [d.date, d.steps]))
    const bw = asOfRow(bodyRows, today, 'weight')
    const weightKg = bw ? Number(bw.weight) : null
    const todayRow = series.find((r) => r.date === today)
    const stepAvg = avgStepsBefore(byDate, today)
    const ctx = {
      bmr: todayRow ? todayRow.bmr : null,
      weightKg,
      avgSteps: stepAvg.avgSteps,
      trainingToday: trainingDates.has(today),
      trainingKcal: trainingKcalMap[today] ?? null,
    }
    const usePattern = pattern && phase === 'cut'
    const info = usePattern ? patternTarget(ctx, today) : linkedTarget(ctx, phase)
    return info ? { ...info, avgSteps: ctx.avgSteps, avgStepsKind: stepAvg.kind, trainingToday: ctx.trainingToday, bmr: ctx.bmr, isPattern: usePattern } : null
  }, [days, bodyRows, series, trainingDates, trainingKcalMap, phase, pattern, today])

  const chartRows = useMemo(() => {
    if (period === 'all') return series
    return series.slice(-Number(period))
  }, [series, period])

  // 歩数グラフは横スクロールで過去に遡れるよう、1日ぶんの幅を固定する
  useEffect(() => {
    const el = stepsScrollRef.current
    if (el) el.scrollLeft = el.scrollWidth
  }, [period, chartRows.length])

  const stepsChartData = useMemo(() => {
    const values = chartRows.map((d) => d.steps)
    return {
      labels: chartRows.map((d) => d.date.slice(5).replace('-', '/')),
      datasets: [
        {
          type: 'line',
          label: '移動平均（7日）',
          data: movingAverage(values),
          borderColor: GREEN_DARK,
          backgroundColor: GREEN_DARK,
          borderWidth: 2.5,
          pointRadius: 0,
          tension: 0.3,
          spanGaps: true,
        },
        {
          type: 'bar',
          label: '歩数',
          data: values,
          backgroundColor: 'rgba(52,199,89,0.45)',
          borderColor: GREEN,
          borderWidth: 1,
          borderRadius: 3,
        },
      ],
    }
  }, [chartRows])

  const stepsChartOptions = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
        tooltip: {
          callbacks: {
            label: (c) => `${c.dataset.label}: ${c.parsed.y != null ? c.parsed.y.toLocaleString('ja-JP') : '—'} 歩`,
          },
        },
      },
      scales: {
        x: { ticks: { maxTicksLimit: 31, font: { size: 10 } }, grid: { display: false } },
        y: {
          title: { display: true, text: '歩数（歩）', font: { size: 11 } },
          ticks: { font: { size: 10 }, callback: (v) => v.toLocaleString('ja-JP') },
          grid: { color: 'rgba(0,0,0,0.05)' },
          beginAtZero: true,
        },
      },
    }),
    []
  )

  const tdeeChartData = useMemo(() => {
    const values = chartRows.map((d) => d.tdee)
    return {
      labels: chartRows.map((d) => d.date.slice(5).replace('-', '/')),
      datasets: [
        {
          label: '推定消費',
          data: values,
          borderColor: GREEN_LIGHT,
          backgroundColor: GREEN_LIGHT,
          borderWidth: 1.5,
          pointRadius: 0,
          tension: 0.2,
          spanGaps: true,
        },
        {
          label: '移動平均（7日）',
          data: movingAverage(values),
          borderColor: GREEN_DARK,
          backgroundColor: GREEN_DARK,
          borderWidth: 3,
          pointRadius: 0,
          tension: 0.3,
          spanGaps: true,
        },
      ],
    }
  }, [chartRows])

  const tdeeChartOptions = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
        tooltip: {
          callbacks: {
            label: (c) => `${c.dataset.label}: ${c.parsed.y != null ? Math.round(c.parsed.y).toLocaleString('ja-JP') : '—'} kcal`,
          },
        },
      },
      scales: {
        x: { ticks: { maxTicksLimit: 6, font: { size: 10 } }, grid: { display: false } },
        y: {
          title: { display: true, text: '推定消費（kcal/日）', font: { size: 11 } },
          ticks: { font: { size: 10 } },
          grid: { color: 'rgba(0,0,0,0.05)' },
        },
      },
    }),
    []
  )

  // ---- 収支チェック ----
  const balance = useMemo(() => {
    const end = shiftDateStr(today, -1) // 昨日まで（今日は未確定）
    const spanDays = weeks * 7
    const start = shiftDateStr(end, -(spanDays - 1))
    const intakeMap = new Map(intakeRows.map((r) => [r.date, Number(r.calories) || 0]))
    const used = series.filter((r) => r.date >= start && r.date <= end && intakeMap.has(r.date) && r.tdee != null)
    if (used.length === 0) return { start, end, spanDays, usedDays: 0 }
    const avgIntake = used.reduce((s, r) => s + intakeMap.get(r.date), 0) / used.length
    const avgTdee = used.reduce((s, r) => s + r.tdee, 0) / used.length
    const cumDiff = used.reduce((s, r) => s + (r.tdee - intakeMap.get(r.date)), 0)
    const theoryLoss = (cumDiff / used.length) * spanDays / 7700 // 記録日の平均から期間全体へ換算
    const firstWin = avgBodyInWindow(bodyRows, start, shiftDateStr(start, 6))
    const lastWin = avgBodyInWindow(bodyRows, shiftDateStr(end, -6), end)
    let dWeight = null
    let dFat = null
    if (firstWin && lastWin) {
      dWeight = lastWin.weight - firstWin.weight
      if (firstWin.fatMass != null && lastWin.fatMass != null) dFat = lastWin.fatMass - firstWin.fatMass
    }
    const fatLoss = dFat != null ? -dFat : null
    const impliedTdee = fatLoss != null ? avgIntake + (fatLoss * 7700) / spanDays : null
    let verdict = null
    if (fatLoss != null) {
      const diff = theoryLoss - fatLoss
      if (Math.abs(diff) <= 0.3) verdict = '理論と実測がよく一致しています。推定消費の精度は良好です。'
      else if (diff > 0.3) verdict = '理論ほど体脂肪が減っていません。推定消費が高めに出ているか、記録漏れ・水分の影響の可能性があります。'
      else verdict = '理論以上に体脂肪が減っています。推定消費は控えめに出ています。'
    }
    return {
      start, end, spanDays, usedDays: used.length, avgIntake, avgTdee, theoryLoss,
      dWeight, dFat, fatLoss, impliedTdee, verdict,
    }
  }, [series, intakeRows, bodyRows, weeks, today])

  const recent = useMemo(() => [...days].slice(-14).reverse(), [days])
  const perStep = useMemo(() => {
    const bw = asOfRow(bodyRows, today, 'weight')
    return bw ? kcalPerStep(Number(bw.weight)) : null
  }, [bodyRows, today])

  return (
    <Layout>
      <BackToBrowse />
      <h1 className="text-[28px] leading-tight font-extrabold tracking-tight text-[#1c1c1e] mb-4">歩数・活動量</h1>

      {/* 今日の目標（歩数連動） */}
      <div className={cardCls}>
        <div className="flex items-center justify-between mb-2">
          <span className="font-extrabold">歩数連動の目標カロリー</span>
          <button
            onClick={() => toggleLinked(!linked)}
            className="relative w-[52px] h-[32px] rounded-full transition-colors shrink-0"
            style={{ background: linked ? GREEN : '#e5e5ea' }}
            aria-label="歩数連動の切り替え"
          >
            <span
              className="absolute top-[2px] w-[28px] h-[28px] rounded-full bg-white shadow"
              style={{ left: linked ? '22px' : '2px', transition: 'left 0.2s' }}
            />
          </button>
        </div>
        <div className="flex items-center justify-between mb-1">
          <span className="font-extrabold text-sm">曜日パターン（減量期）</span>
          <button
            onClick={() => togglePattern(!pattern)}
            className="relative w-[52px] h-[32px] rounded-full transition-colors shrink-0"
            style={{ background: pattern ? GREEN : '#e5e5ea' }}
            aria-label="曜日パターンの切り替え"
          >
            <span
              className="absolute top-[2px] w-[28px] h-[28px] rounded-full bg-white shadow"
              style={{ left: pattern ? '22px' : '2px', transition: 'left 0.2s' }}
            />
          </button>
        </div>
        <p className="text-xs text-slate-400 mb-3">
          土・日・月は推定消費 −200 kcal、火〜金は −500 kcal。トレーニング日とその翌日にエネルギーを寄せます（週平均の目標は約1,650 kcal、実測の維持カロリーに対して約 −350 kcal/日の赤字）。
        </p>
        {targetInfo ? (
          <div>
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">生活基礎（基礎代謝 {fmt(targetInfo.bmr)} × 1.2）</span>
                <span className="font-bold">{fmt(targetInfo.base)} kcal</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">歩数分（{avgStepsKindLabel(targetInfo.avgStepsKind)} {fmt(targetInfo.avgSteps)} 歩）</span>
                <span className="font-bold">{fmt(targetInfo.stepsKcal)} kcal</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">トレーニング分{targetInfo.trainingToday ? '（今日はトレーニング日）' : ''}</span>
                <span className="font-bold">{fmt(targetInfo.trainingKcal)} kcal</span>
              </div>
              <div className="flex justify-between border-t border-black/5 pt-1.5">
                <span className="text-slate-500">推定消費</span>
                <span className="font-bold">{fmt(targetInfo.tdee)} kcal</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">
                  {targetInfo.isPattern
                    ? `曜日パターンの調整（${targetInfo.delta === PATTERN_HIGH ? '高めの日' : '低めの日'}）`
                    : `${PHASE_LABEL[phase]}の調整`}
                </span>
                <span className="font-bold">{targetInfo.delta > 0 ? `+${targetInfo.delta}` : targetInfo.delta} kcal</span>
              </div>
            </div>
            <div className="flex items-baseline gap-1 mt-3">
              <span className="text-sm font-bold text-slate-500">今日の目標</span>
              <span className="text-[30px] leading-none font-extrabold" style={{ color: GREEN_DARK }}>
                {fmt(targetInfo.target)}
              </span>
              <span className="text-slate-400 font-bold text-sm">kcal</span>
            </div>
            <p className="text-xs text-slate-400 mt-2">
              {targetInfo.isPattern
                ? '曜日パターンON：栄養画面の目標カロリーに、この計算が毎日反映されます（調整量は曜日で変わります）。'
                : pattern && phase !== 'cut'
                  ? '曜日パターンは減量期でのみ有効です。今はフェーズ調整で計算しています。'
                  : linked
                    ? '連動ON：栄養画面の目標カロリーに、この計算が毎日反映されます。'
                    : '連動OFF：栄養画面は固定の目標カロリーを使っています。ONにすると毎日の目標がここでの計算に切り替わります。'}
            </p>
          </div>
        ) : (
          <p className="text-sm text-slate-400">
            {loaded ? '歩数データがまだ足りないため計算できません。同期が進むと表示されます。' : '読み込み中…'}
          </p>
        )}
      </div>

      {/* 期間切替 */}
      <div className="flex bg-white rounded-full p-1 shadow-sm border border-black/5 mb-4">
        {PERIODS.map(([key, label]) => (
          <button
            key={key}
            onClick={() => setPeriod(key)}
            className={`flex-1 rounded-full py-1.5 text-sm font-bold ${period === key ? 'shadow-sm' : 'text-slate-500'}`}
            style={period === key ? { background: '#e5f8ec', color: GREEN_DARK } : {}}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 歩数グラフ（横スクロール） */}
      <div className={cardCls}>
        <div className="font-extrabold mb-2">歩数の推移</div>
        {chartRows.length > 0 ? (
          <div ref={stepsScrollRef} className="overflow-x-auto">
            <div style={{ width: Math.max(chartRows.length * 14, 320), minWidth: '100%', height: 208 }}>
              <Chart type="bar" data={stepsChartData} options={stepsChartOptions} />
            </div>
          </div>
        ) : (
          <p className="text-sm text-slate-400">{loaded ? 'まだ歩数データがありません。毎朝、ヘルスケアから自動で同期されます。' : '読み込み中…'}</p>
        )}
        <p className="text-xs text-slate-400 mt-1">グラフは左右にスクロールして過去に遡れます。</p>
      </div>

      {/* 推定消費グラフ */}
      <div className={cardCls}>
        <div className="font-extrabold mb-2">推定消費カロリーの推移</div>
        {chartRows.some((d) => d.tdee != null) ? (
          <div className="h-52">
            <Chart type="line" data={tdeeChartData} options={tdeeChartOptions} />
          </div>
        ) : (
          <p className="text-sm text-slate-400">{loaded ? '推定消費を計算できるデータがまだありません。' : '読み込み中…'}</p>
        )}
        <p className="text-xs text-slate-400 mt-1">各日の実歩数から計算した推定消費です（目標計算用の平均ベースとは別計算）。</p>
      </div>

      {/* 収支チェック */}
      <div className={cardCls}>
        <div className="flex items-center justify-between mb-2">
          <span className="font-extrabold">収支チェック</span>
          <div className="flex bg-black/5 rounded-full p-0.5">
            {BALANCE_WEEKS.map((w) => (
              <button
                key={w}
                onClick={() => setWeeks(w)}
                className={`rounded-full px-3 py-1 text-xs font-bold ${weeks === w ? 'bg-white shadow-sm' : 'text-slate-500'}`}
                style={weeks === w ? { color: GREEN_DARK } : {}}
              >
                {w}週間
              </button>
            ))}
          </div>
        </div>
        <p className="text-xs text-slate-400 mb-2">
          {balance.start.slice(5).replace('-', '/')} 〜 {balance.end.slice(5).replace('-', '/')}（昨日まで）・ 記録のある {balance.usedDays}/{balance.spanDays} 日で計算
        </p>
        {balance.usedDays > 0 ? (
          <div>
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">平均摂取カロリー</span>
                <span className="font-bold">{fmt(balance.avgIntake)} kcal/日</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">平均推定消費</span>
                <span className="font-bold">{fmt(balance.avgTdee)} kcal/日</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">差分（消費 − 摂取）</span>
                <span className="font-bold" style={{ color: GREEN_DARK }}>{fmt(balance.avgTdee - balance.avgIntake)} kcal/日</span>
              </div>
              <div className="flex justify-between border-t border-black/5 pt-1.5">
                <span className="text-slate-500">理論上の脂肪減少（差分 ÷ 7,700）</span>
                <span className="font-bold">{balance.theoryLoss != null ? `${Math.round(balance.theoryLoss * 10) / 10} kg` : '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">実測の体重変化（7日平均どうし）</span>
                <span className="font-bold" style={{ color: balance.dWeight != null && balance.dWeight < 0 ? GREEN_DARK : undefined }}>{fmtKg(balance.dWeight)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">実測の体脂肪量変化</span>
                <span className="font-bold" style={{ color: balance.dFat != null && balance.dFat < 0 ? GREEN_DARK : undefined }}>{fmtKg(balance.dFat)}</span>
              </div>
              {balance.impliedTdee != null && (
                <div className="flex justify-between">
                  <span className="text-slate-500">実績から逆算した消費</span>
                  <span className="font-bold">
                    {fmt(balance.impliedTdee)} kcal/日
                    <span className="text-xs text-slate-400 font-semibold">
                      {' '}（推定と {balance.impliedTdee - balance.avgTdee >= 0 ? '+' : ''}{Math.round(balance.impliedTdee - balance.avgTdee)} kcal の差）
                    </span>
                  </span>
                </div>
              )}
            </div>
            {balance.verdict && (
              <p className="text-sm font-bold mt-3 rounded-xl px-3 py-2" style={{ background: '#e5f8ec', color: GREEN_DARK }}>
                {balance.verdict}
              </p>
            )}
            <p className="text-xs text-slate-400 mt-2">
              体脂肪量は家庭用体組成計の値のため、絶対値ではなく「変化量」で比べています。体重は水分・グリコーゲンでも動くので、体脂肪量の変化を主に見てください。記録のない日は計算から除いています。
            </p>
          </div>
        ) : (
          <p className="text-sm text-slate-400">{loaded ? 'この期間は、歩数と食事の両方が揃った日がまだありません。' : '読み込み中…'}</p>
        )}
      </div>

      {/* 直近リスト */}
      {recent.length > 0 && (
        <div className={cardCls}>
          <div className="font-extrabold mb-1">直近14日</div>
          <ul className="divide-y divide-black/5">
            {recent.map((d) => (
              <li key={d.date} className="flex items-center gap-2 py-2 text-sm">
                <span className="font-bold w-[86px] shrink-0">
                  {d.date.slice(5).replace('-', '/')}（{dowLabel(d.date)}）
                </span>
                <span className="font-extrabold w-[76px] shrink-0 text-right">{fmt(d.steps)} 歩</span>
                <span className="text-slate-400 flex-1">
                  {d.distance_m != null ? `${(d.distance_m / 1000).toFixed(1)} km` : ''}
                  {perStep != null ? ` ・ 歩数分 約${Math.round(d.steps * perStep)} kcal` : ''}
                </span>
                {trainingDates.has(d.date) && (
                  <span className="text-[11px] font-extrabold rounded-full px-2 py-0.5 shrink-0" style={{ background: '#e5f8ec', color: GREEN_DARK }}>
                    トレーニング{trainingKcalMap[d.date] != null ? ` +${trainingKcalMap[d.date]}` : ''}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4">
        <div className="font-extrabold mb-1 text-sm">計算の前提</div>
        <p className="text-xs text-slate-500 leading-relaxed">
          歩数分は「歩幅70cm・歩行コスト0.53 kcal/kg/km」で体重から換算した正味の消費です。基礎代謝は最新のInBody測定値を使います（無い場合は除脂肪体重から推定）。トレーニング分はセット・レップ方式で、種目の大きさによる1セット単価（大24・中16・小13 kcal）にレップ補正（12回基準で0.7〜1.4倍）を掛けて合計します。休憩時間は計算に入れません。目標計算の歩数平均は「前日までの直近14日」から対象日と同じ区分（平日／休日）の日だけを平均するため、当日の歩き始めで目標が暴れることはありません。スマホを持っていない時間（家トレ中など）の活動は歩数に含まれません。曜日パターン（減量期）は、推定消費に対して土・日・月は −200 kcal、火〜金は −500 kcal として目標を作ります。
        </p>
      </div>
    </Layout>
  )
}
