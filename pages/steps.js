import { useEffect, useMemo, useState } from 'react'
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
  loadGoalsSettings,
  saveGoalsSettings,
  fetchActivityContext,
  linkedTarget,
  kcalPerStep,
  shiftDateStr,
  PHASE_LABEL,
} from '../lib/activity'

// 歩数・活動量ページ（メニュー配下）
// - Apple Health から同期した日次歩数の推移
// - 歩数連動の目標カロリー（推定消費の内訳）と連動 ON/OFF
// - 栄養画面の目標は、この連動が ON のとき日ごとに自動計算される

// 汎用 Chart コンポーネント（棒＋線の複合）はコントローラの明示登録が必要
ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, BarController, LineController, Tooltip, Legend)

const GREEN = '#34c759'
const GREEN_DARK = '#248a3d'
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']
const cardCls = 'bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4'

function fmt(n) {
  return n == null ? '—' : Math.round(n).toLocaleString('ja-JP')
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

export default function Steps() {
  const today = todayStr()
  const [days, setDays] = useState([])
  const [trainingDates, setTrainingDates] = useState(new Set())
  const [ctx, setCtx] = useState(null)
  const [linked, setLinked] = useState(false)
  const [phase, setPhase] = useState('cut')
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    const s = loadGoalsSettings()
    setLinked(!!s.linked)
    if (s.phase && PHASE_LABEL[s.phase]) setPhase(s.phase)
    ;(async () => {
      try {
        const from = shiftDateStr(today, -61)
        const res = await api(`/api/steps?from=${from}&to=${today}`)
        if (res.ok) {
          const data = await res.json()
          setDays(data.days || [])
          setTrainingDates(new Set(data.training_dates || []))
        }
        setCtx(await fetchActivityContext(today))
      } catch {}
      setLoaded(true)
    })()
  }, [today])

  function toggleLinked(v) {
    setLinked(v)
    saveGoalsSettings({ linked: v })
  }

  const targetInfo = useMemo(() => (ctx ? linkedTarget(ctx, phase) : null), [ctx, phase])

  const chartRows = useMemo(() => days.slice(-30), [days])
  const chartData = useMemo(() => {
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

  const chartOptions = useMemo(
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
        x: { ticks: { maxTicksLimit: 8, font: { size: 10 } }, grid: { display: false } },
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

  const recent = useMemo(() => [...days].slice(-14).reverse(), [days])
  const perStep = ctx && ctx.weightKg ? kcalPerStep(ctx.weightKg) : null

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
        {targetInfo ? (
          <div>
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">生活基礎（基礎代謝 {fmt(ctx.bmr)} × 1.2）</span>
                <span className="font-bold">{fmt(targetInfo.base)} kcal</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">歩数分（直近7日平均 {fmt(ctx.avgSteps)} 歩）</span>
                <span className="font-bold">{fmt(targetInfo.stepsKcal)} kcal</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">トレーニング分{ctx.trainingToday ? '（今日はトレーニング日）' : ''}</span>
                <span className="font-bold">{fmt(targetInfo.trainingKcal)} kcal</span>
              </div>
              <div className="flex justify-between border-t border-black/5 pt-1.5">
                <span className="text-slate-500">推定消費</span>
                <span className="font-bold">{fmt(targetInfo.tdee)} kcal</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{PHASE_LABEL[phase]}の調整</span>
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
              {linked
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

      {/* 歩数グラフ */}
      <div className={cardCls}>
        <div className="font-extrabold mb-2">歩数の推移（直近30日）</div>
        {chartRows.length > 0 ? (
          <div className="h-52">
            <Chart type="bar" data={chartData} options={chartOptions} />
          </div>
        ) : (
          <p className="text-sm text-slate-400">{loaded ? 'まだ歩数データがありません。毎朝、ヘルスケアから自動で同期されます。' : '読み込み中…'}</p>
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
                    トレーニング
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
          歩数分は「歩幅70cm・歩行コスト0.53 kcal/kg/km」で体重から換算した正味の消費です。基礎代謝は最新のInBody測定値を使います（無い場合は除脂肪体重から推定）。トレーニング分は1回 +200 kcal の固定推定です。歩数の平均は「前日までの直近7日」で計算するため、当日の歩き始めで目標が暴れることはありません。スマホを持っていない時間（家トレ中など）の活動は歩数に含まれません。
        </p>
      </div>
    </Layout>
  )
}
