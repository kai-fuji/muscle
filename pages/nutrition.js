import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/router'
import Link from 'next/link'
import Layout from '../components/Layout'
import AmountSheet, { itemSource } from '../components/AmountSheet'
import { api, todayStr } from '../lib/client'
import {
  linkedTarget,
  patternTarget,
  PATTERN_HIGH,
  avgStepsKindLabel,
  migratePhaseSettings,
  effectiveGoalCalories,
  goalScheduleEntry,
  PHASE_HISTORY_DEFAULT,
  LEAN_BULK_GOALS,
  CUT_ARCHIVE_GOALS,
} from '../lib/activity'

// 栄養画面（カロミル式）
// - 日次サマリー: カロリー＋PFCバーのみ（糖質・食物繊維・塩分は表示しない）
// - 食事区分（朝食/昼食/夕食/間食）ごとにアイテム明細を持ち、合計は nutrition テーブルへAPI側で同期される
// - 追加フロー: 「＋」や「食事を記録」から記録画面（/nutrition-add・カロミル式の全画面）へ遷移
// - 既存アイテムのタップ → 量指定シート（グラム⇔％ 連動）で編集
// - アイテムの無い過去日は従来の日次合計＋PFCバーだけ表示する

const MEALS = ['朝食', '昼食', '夕食', '間食']
const ORANGE = '#ff9500'

// 目標はフェーズ別（減量期／維持期／増量期）に持ち、各フェーズは
// 「カロリー＋PFCバランス（％）」で設定する。グラム目標は自動計算。
const PHASES = [
  ['cut', '減量期'],
  ['maintain', '維持期'],
  ['bulk', '増量期'],
]
const PHASE_LABEL = { cut: '減量期', maintain: '維持期', bulk: '増量期' }
const GOALS_KEY = 'mv3-nutrition-goals-v2'
const OLD_GOALS_KEY = 'mv3-nutrition-goals'

// 当日分をすぐ出すための表示キャッシュ（stale-while-revalidate）
// 開いた瞬間に前回の内容を描画し、裏で最新を取り直して上書きする。
const DAY_CACHE_KEY = 'mv3-nutrition-day-v1'
function readDayCache() {
  try {
    return JSON.parse(localStorage.getItem(DAY_CACHE_KEY) || '{}')
  } catch {
    return {}
  }
}
function writeDayCache(date, data) {
  try {
    const cache = readDayCache()
    cache[date] = data
    const keys = Object.keys(cache).sort()
    while (keys.length > 14) delete cache[keys.shift()]
    localStorage.setItem(DAY_CACHE_KEY, JSON.stringify(cache))
  } catch {}
}

function defaultPhaseGoals() {
  return {
    // 減量期は 2026-12-24 終了済み。保存用の目標値（週平均約1,650kcal）
    cut: { ...CUT_ARCHIVE_GOALS },
    maintain: { calories: 2350, pPct: 20, fPct: 20, cPct: 60 },
    // 増量期（リーンバルク、2026-12-25〜）。カロリーは日付で自動切替
    bulk: { ...LEAN_BULK_GOALS, schedule: LEAN_BULK_GOALS.schedule.map((s) => ({ ...s })) },
  }
}

// カロリー×PFC％ → グラム目標（P・Cは4kcal/g、Fは9kcal/g）
function pctToGrams(g) {
  const r1 = (v) => Math.round(v * 10) / 10
  return {
    calories: g.calories,
    protein: r1(((g.calories * g.pPct) / 100) / 4),
    fat: r1((((g.calories * g.fPct) / 100) / 9)),
    carbs: r1((((g.calories * g.cPct) / 100) / 4)),
  }
}

function round1(v) {
  return Math.round((v || 0) * 10) / 10
}

function shiftDate(dateStr, delta) {
  const d = new Date(`${dateStr}T00:00:00`)
  d.setDate(d.getDate() + delta)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function itemPercent(item) {
  if (item.percent != null) return Math.round(item.percent)
  if (item.base_g && item.grams) return Math.round((item.grams / item.base_g) * 100)
  return null
}

function Bar({ label, value, goal, unit, color }) {
  const over = goal > 0 && value > goal
  const pct = goal > 0 ? Math.min(100, (value / goal) * 100) : 0
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-bold text-slate-500">{label}</span>
        <span className={over ? 'font-bold text-[#ff453a]' : 'font-bold'}>
          {unit === 'kcal' ? Math.round(value) : round1(value)}
          <span className="text-slate-400 font-semibold text-xs"> / {goal}{unit} {over ? '超過' : ''}</span>
        </span>
      </div>
      <div className="h-2 bg-black/5 rounded-full mt-1 overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: over ? '#ff453a' : color }} />
      </div>
    </div>
  )
}

export default function Nutrition() {
  const router = useRouter()
  const [date, setDate] = useState(todayStr())
  const [items, setItems] = useState([])
  const [dayTotal, setDayTotal] = useState(null) // nutrition テーブルの日次合計（アイテムが無い日用）
  const [phase, setPhase] = useState('bulk')
  const [phaseGoals, setPhaseGoals] = useState(defaultPhaseGoals)
  const [phaseHistory, setPhaseHistory] = useState(PHASE_HISTORY_DEFAULT)
  const [editingGoals, setEditingGoals] = useState(false)
  const [message, setMessage] = useState('')
  // 歩数連動: ON のとき目標カロリーを歩数・トレーニングから日ごとに自動計算する
  const [linked, setLinked] = useState(false)
  // 曜日パターン（減量期）: ON のとき調整量を曜日で変える（土日月 -200 / 火〜金 -500）
  const [pattern, setPattern] = useState(false)
  const [activityCtx, setActivityCtx] = useState(null) // /api/nutrition-day の activity（目標計算の材料）

  // 量指定シート: {mode:'new'|'edit', itemId?, meal, source}
  const [amount, setAmount] = useState(null)

  // 手入力の合計調整
  const [manual, setManual] = useState({ calories: '', protein: '', fat: '', carbs: '' })

  useEffect(() => {
    try {
      // 2026-12-25 リーンバルク移行（減量期設定を保存したまま増量期へ切替）を一度だけ適用
      const saved = migratePhaseSettings()
      if (saved && saved.byPhase) {
        setPhaseGoals({ ...defaultPhaseGoals(), ...saved.byPhase })
        if (saved.phase && PHASE_LABEL[saved.phase]) setPhase(saved.phase)
        setLinked(!!saved.linked)
        setPattern(!!saved.pattern)
        if (Array.isArray(saved.phaseHistory) && saved.phaseHistory.length) setPhaseHistory(saved.phaseHistory)
        return
      }
      // 旧形式（グラム直接指定）からの移行：維持期の値として引き継ぐ
      const old = JSON.parse(localStorage.getItem(OLD_GOALS_KEY) || 'null')
      if (old && old.calories) {
        const pPct = Math.round(((old.protein || 0) * 4 * 100) / old.calories)
        const fPct = Math.round(((old.fat || 0) * 9 * 100) / old.calories)
        const cPct = Math.max(0, 100 - pPct - fPct)
        setPhaseGoals((pg) => ({ ...pg, maintain: { calories: old.calories, pPct, fPct, cPct } }))
      }
    } catch {}
  }, [])

  // 自動計算が有効か（歩数連動ON、または減量期で曜日パターンON）
  const autoTarget = linked || (pattern && phase === 'cut')

  // 歩数連動（または曜日パターン）の材料が揃えば、その日の目標を自動計算する
  const activity = useMemo(() => {
    if (!autoTarget || !activityCtx) return null
    const usePattern = pattern && phase === 'cut'
    const info = usePattern ? patternTarget(activityCtx, date) : linkedTarget(activityCtx, phase)
    return info
      ? { ...info, avgSteps: activityCtx.avgSteps, avgStepsKind: activityCtx.avgStepsKind, trainingToday: activityCtx.trainingToday, isPattern: usePattern }
      : null
  }, [autoTarget, pattern, phase, date, activityCtx])

  const goals = useMemo(() => {
    const g = phaseGoals[phase]
    // 増量期のカロリー目標は日付で自動切替（連休中2,050 → 2027-01-04から2,200）
    const baseCalories = effectiveGoalCalories(g, date)
    const calories = autoTarget && activity ? activity.target : baseCalories
    return pctToGrams({ ...g, calories })
  }, [phaseGoals, phase, autoTarget, activity, date])

  const scheduleEntry = goalScheduleEntry(phaseGoals[phase], date)

  function persistGoals(ph, byPhase) {
    try {
      // linked など他の設定を消さないよう既存値とマージする
      const cur = JSON.parse(localStorage.getItem(GOALS_KEY) || 'null') || {}
      localStorage.setItem(GOALS_KEY, JSON.stringify({ ...cur, phase: ph, byPhase }))
    } catch {}
  }

  function switchPhase(key) {
    setPhase(key)
    persistGoals(key, phaseGoals)
  }

  const loadSeq = useRef(0)
  const loadDay = useCallback(async (d) => {
    const seq = ++loadSeq.current
    // キャッシュがあればまず即時表示し、裏で最新を取り直す
    const cached = readDayCache()[d]
    if (cached) {
      setItems(cached.items || [])
      setDayTotal(cached.dayTotal || null)
      setActivityCtx(cached.activity || null)
    }
    const res = await api(`/api/nutrition-day?date=${d}`)
    if (!res.ok || seq !== loadSeq.current) return
    const data = await res.json()
    if (seq !== loadSeq.current) return
    setItems(data.items || [])
    setDayTotal(data.dayTotal || null)
    setActivityCtx(data.activity || null)
    writeDayCache(d, data)
  }, [])

  useEffect(() => {
    loadDay(date)
  }, [date, loadDay])

  // 記録画面から戻ってきた日付を引き継ぐ
  useEffect(() => {
    if (router.isReady && router.query.date) setDate(router.query.date)
  }, [router.isReady, router.query.date])

  const totals = useMemo(() => {
    if (items.length > 0) {
      return {
        calories: items.reduce((s, i) => s + (i.calories || 0), 0),
        protein: items.reduce((s, i) => s + (i.protein || 0), 0),
        fat: items.reduce((s, i) => s + (i.fat || 0), 0),
        carbs: items.reduce((s, i) => s + (i.carbs || 0), 0),
      }
    }
    return dayTotal || { calories: 0, protein: 0, fat: 0, carbs: 0 }
  }, [items, dayTotal])

  useEffect(() => {
    setManual({
      calories: totals.calories ? Math.round(totals.calories) : '',
      protein: totals.protein ? round1(totals.protein) : '',
      fat: totals.fat ? round1(totals.fat) : '',
      carbs: totals.carbs ? round1(totals.carbs) : '',
    })
  }, [totals])

  function openAdd(meal) {
    router.push(`/nutrition-add?date=${date}&meal=${encodeURIComponent(meal)}`)
  }

  async function deleteItem(item) {
    if (!confirm(`「${item.name}」を削除しますか？`)) return
    const res = await api(`/api/nutrition-items?id=${item.id}`, { method: 'DELETE' })
    if (res.ok) {
      setAmount(null)
      loadDay(date)
    }
  }

  async function saveManual(e) {
    e.preventDefault()
    const res = await api('/api/nutrition', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date, ...manual }),
    })
    if (res.ok) {
      setMessage('合計を保存しました')
      loadDay(date)
    } else {
      const d = await res.json().catch(() => ({}))
      setMessage(d.error || '保存に失敗しました')
    }
  }

  function saveGoals() {
    persistGoals(phase, phaseGoals)
    setEditingGoals(false)
  }

  // カロリー目標の編集。schedule があるフェーズ（増量期）は表示中の日付に
  // 適用される期間の値を更新する（連休中と仕事再開後で別々に調整できる）。
  function setPhaseCalories(value) {
    setPhaseGoals((pg) => {
      const cur = { ...pg[phase] }
      if (Array.isArray(cur.schedule) && cur.schedule.length) {
        const entry = goalScheduleEntry(cur, date)
        cur.schedule = cur.schedule.map((s) => (entry && s.from === entry.from ? { ...s, calories: value } : s))
        if (!entry) cur.calories = value
      } else {
        cur.calories = value
      }
      return { ...pg, [phase]: cur }
    })
  }

  function setPhaseGoal(key, value) {
    setPhaseGoals((pg) => {
      const cur = { ...pg[phase], [key]: value }
      // P・Fを変えたら C を自動で残りに合わせる（合計100%を維持）
      if (key === 'pPct' || key === 'fPct') {
        cur.cPct = Math.max(0, 100 - (cur.pPct || 0) - (cur.fPct || 0))
      }
      return { ...pg, [phase]: cur }
    })
  }

  const remaining = Math.round(goals.calories - totals.calories)
  const cardCls = 'bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4'

  return (
    <Layout>
      {/* 日付切替 */}
      <div className="flex items-center justify-between mb-3">
        <button onClick={() => setDate(shiftDate(date, -1))} className="w-9 h-9 rounded-full bg-white shadow-sm border border-black/5 font-bold text-slate-500">‹</button>
        <input
          type="date"
          value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          className="bg-transparent font-extrabold text-lg text-center"
        />
        <button onClick={() => setDate(shiftDate(date, 1))} className="w-9 h-9 rounded-full bg-white shadow-sm border border-black/5 font-bold text-slate-500">›</button>
      </div>

      {/* サマリー */}
      <div className={cardCls}>
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-baseline gap-1">
              <span className={`text-[34px] leading-none font-extrabold ${totals.calories > goals.calories ? 'text-[#ff453a]' : ''}`}>
                {Math.round(totals.calories)}
              </span>
              <span className="text-slate-400 font-bold text-sm">/ {goals.calories} kcal</span>
            </div>
            <div className="text-sm font-bold mt-1" style={{ color: remaining >= 0 ? ORANGE : '#ff453a' }}>
              {remaining >= 0 ? `あと ${remaining} kcal` : `${-remaining} kcal 超過`}
            </div>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <span className="text-xs font-extrabold rounded-full px-2.5 py-1" style={{ background: '#fff4e0', color: ORANGE }}>
              {phase === 'bulk' ? '増量期（リーンバルク）' : PHASE_LABEL[phase]}
            </span>
            {autoTarget && (
              <Link href="/steps" className="text-xs font-extrabold rounded-full px-2.5 py-1" style={{ background: '#e5f8ec', color: '#248a3d' }}>
                {activity?.isPattern ? '曜日パターン' : '歩数連動'}
              </Link>
            )}
            <button onClick={() => setEditingGoals((v) => !v)} className="text-xs font-bold text-slate-400 border border-black/10 rounded-full px-3 py-1.5">
              目標を編集
            </button>
          </div>
        </div>
        {!autoTarget && scheduleEntry && (
          <div className="text-xs text-slate-400 font-semibold mt-2">
            {scheduleEntry.label}の目標 {scheduleEntry.calories.toLocaleString('ja-JP')} kcal
            {phaseGoals[phase].schedule
              .filter((s) => s.from > date)
              .map((s) => `・${s.from.slice(5).replace('-', '/')}から${s.calories.toLocaleString('ja-JP')} kcal（${s.label}）`)
              .join('')}
          </div>
        )}
        {autoTarget && activity && (
          <Link href="/steps" className="block text-xs text-slate-400 font-semibold mt-2">
            推定消費 {activity.tdee} kcal（{avgStepsKindLabel(activity.avgStepsKind)} {activity.avgSteps != null ? activity.avgSteps.toLocaleString('ja-JP') : '—'} 歩{activity.trainingToday ? '・トレーニング日' : ''}）{activity.isPattern ? `・曜日パターン ${activity.delta}（${activity.delta === PATTERN_HIGH ? '高めの日' : '低めの日'}）` : ''}から自動計算 ›
          </Link>
        )}
        <div className="h-2.5 bg-black/5 rounded-full mt-3 mb-4 overflow-hidden">
          <div
            className="h-full rounded-full"
            style={{
              width: `${goals.calories > 0 ? Math.min(100, (totals.calories / goals.calories) * 100) : 0}%`,
              background: totals.calories > goals.calories ? '#ff453a' : ORANGE,
            }}
          />
        </div>
        <div className="space-y-3">
          <Bar label="たんぱく質" value={totals.protein} goal={goals.protein} unit="g" color="#ff2d55" />
          <Bar label="脂質" value={totals.fat} goal={goals.fat} unit="g" color="#ffd60a" />
          <Bar label="炭水化物" value={totals.carbs} goal={goals.carbs} unit="g" color="#5ac8fa" />
        </div>
        {editingGoals && (
          <div className="mt-4 bg-[#f2f2f7] rounded-2xl p-3">
            <div className="flex bg-black/5 rounded-full p-1 mb-3">
              {PHASES.map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => switchPhase(key)}
                  className={`flex-1 rounded-full py-1.5 text-sm font-bold ${phase === key ? 'bg-white shadow-sm' : 'text-slate-500'}`}
                  style={phase === key ? { color: ORANGE } : {}}
                >
                  {label}
                </button>
              ))}
            </div>
            {autoTarget ? (
              <div className="mb-2 bg-white border border-black/10 rounded-xl px-3 py-2">
                <span className="text-xs text-slate-400 font-bold">摂取カロリー（{activity?.isPattern ? '曜日パターン' : '歩数連動'}で自動計算）</span>
                {activity ? (
                  <div className="font-bold">
                    {activity.target} kcal
                    <span className="text-xs text-slate-400 font-semibold">
                      {' '}（推定消費 {activity.tdee} kcal {activity.delta >= 0 ? '+' : '−'} {Math.abs(activity.delta)}{activity.isPattern ? `・${activity.delta === PATTERN_HIGH ? '高めの日' : '低めの日'}` : ''}）
                    </span>
                  </div>
                ) : (
                  <div className="text-sm font-bold text-slate-500">歩数データ不足のため固定目標を使用中</div>
                )}
                {activity?.isPattern && (
                  <div className="text-xs text-slate-400 font-semibold">曜日パターン：土日月は維持 −200 kcal、火〜金は維持 −500 kcal</div>
                )}
                <Link href="/steps" className="text-xs font-bold" style={{ color: '#248a3d' }}>
                  歩数・活動量を開く ›
                </Link>
              </div>
            ) : (
              <label className="block mb-2">
                <span className="text-xs text-slate-400 font-bold">
                  摂取カロリー（kcal）{scheduleEntry ? `・${scheduleEntry.label}の目標（日付で自動切替）` : ''}
                </span>
                <input
                  className="w-full border border-black/10 rounded-xl px-3 py-2 bg-white text-base font-bold"
                  inputMode="numeric"
                  value={effectiveGoalCalories(phaseGoals[phase], date)}
                  onChange={(e) => setPhaseCalories(parseFloat(e.target.value) || 0)}
                />
                {phaseGoals[phase].schedule && (
                  <span className="block text-xs text-slate-400 font-semibold mt-1">
                    {phaseGoals[phase].schedule
                      .map((s) => `${s.label}（${s.from.slice(5).replace('-', '/')}〜）${s.calories.toLocaleString('ja-JP')} kcal`)
                      .join(' ／ ')}
                  </span>
                )}
              </label>
            )}
            <div className="grid grid-cols-3 gap-2">
              {[
                ['pPct', 'P たんぱく質 %'],
                ['fPct', 'F 脂質 %'],
                ['cPct', 'C 炭水化物 %'],
              ].map(([key, label]) => (
                <label key={key} className="block">
                  <span className="text-xs text-slate-400 font-bold">{label}</span>
                  <input
                    className="w-full border border-black/10 rounded-xl px-2 py-1.5 bg-white text-base"
                    inputMode="numeric"
                    value={phaseGoals[phase][key]}
                    onChange={(e) => setPhaseGoal(key, parseFloat(e.target.value) || 0)}
                  />
                </label>
              ))}
            </div>
            <p className="text-xs text-slate-500 mt-2">
              グラム目標（自動計算）：P {goals.protein}g ・ F {goals.fat}g ・ C {goals.carbs}g
              {phaseGoals[phase].pPct + phaseGoals[phase].fPct + phaseGoals[phase].cPct !== 100 && (
                <span className="text-[#ff453a] font-bold">
                  {' '}／ PFC合計が{phaseGoals[phase].pPct + phaseGoals[phase].fPct + phaseGoals[phase].cPct}%です（100%が目安）
                </span>
              )}
            </p>
            <button onClick={saveGoals} className="w-full mt-2 text-white font-bold rounded-xl py-2 text-sm" style={{ background: ORANGE }}>
              目標を保存
            </button>
          </div>
        )}
      </div>

      {/* フェーズ履歴（減量期 → 増量期） */}
      <details className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4">
        <summary className="text-sm font-bold text-slate-500 cursor-pointer">
          フェーズ履歴（現在：{phase === 'bulk' ? '増量期（リーンバルク）' : PHASE_LABEL[phase]}）
        </summary>
        <div className="mt-3 space-y-3">
          {phaseHistory.map((h, i) => (
            <div key={`${h.key}-${h.from || ''}-${i}`} className="bg-[#f2f2f7] rounded-2xl p-3">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-sm" style={{ color: h.key === phase ? ORANGE : undefined }}>
                  {h.label}
                </span>
                <span className="text-xs font-bold text-slate-400">
                  {h.from ? `${h.from.replaceAll('-', '/')}〜` : ''}
                  {h.to ? `〜${h.to.replaceAll('-', '/')}` : h.from ? '継続中' : ''}
                </span>
              </div>
              <p className="text-xs text-slate-500 font-semibold mt-1">{h.summary}</p>
              {h.result && <p className="text-xs text-slate-500 font-semibold mt-0.5">{h.result}</p>}
            </div>
          ))}
          <p className="text-xs text-slate-400 font-semibold">
            曜日パターン（高め／低めの日）は減量期専用のため、増量期では無効です。減量期の目標は「目標を編集」の減量期タブに保存されています。
          </p>
        </div>
      </details>

      {/* 食事区分ごとの明細 */}
      {MEALS.map((meal) => {
        const mealItems = items.filter((i) => i.meal === meal)
        const subtotal = mealItems.reduce((s, i) => s + (i.calories || 0), 0)

        return (
          <div key={meal} className={cardCls}>
            <div className="flex items-center justify-between mb-1">
              <span className="font-extrabold">{meal}</span>
              <span className="text-sm font-bold text-slate-400">{Math.round(subtotal)} kcal</span>
              <button
                onClick={() => openAdd(meal)}
                className="w-8 h-8 rounded-full text-white font-bold text-lg leading-none"
                style={{ background: ORANGE }}
                aria-label={`${meal}に追加`}
              >
                ＋
              </button>
            </div>
            {mealItems.length === 0 ? (
              <p className="text-sm text-slate-400 py-1">記録なし</p>
            ) : (
              <ul className="divide-y">
                {mealItems.map((item) => {
                  const pct = itemPercent(item)
                  return (
                    <li key={item.id}>
                      <button
                        onClick={() => setAmount({ mode: 'edit', itemId: item.id, meal: item.meal, source: itemSource(item), initItem: item })}
                        className="w-full py-2 flex items-center gap-2 text-left"
                      >
                        <span className="flex-1 min-w-0">
                          <span className="block font-bold truncate">{item.name}</span>
                          <span className="block text-xs text-slate-400">
                            {item.brand ? `${item.brand} ・ ` : ''}
                            {item.grams != null ? `${round1(item.grams)}g` : ''}
                            {pct != null ? `（${pct}%）` : ''}
                          </span>
                          <span className="block text-xs font-bold mt-0.5">
                            <span style={{ color: '#ff2d55' }}>P {round1(item.protein || 0)}g</span>
                            <span className="ml-2" style={{ color: '#d9a400' }}>F {round1(item.fat || 0)}g</span>
                            <span className="ml-2" style={{ color: '#32ade6' }}>C {round1(item.carbs || 0)}g</span>
                          </span>
                        </span>
                        <span className="text-sm font-bold">{Math.round(item.calories)} kcal</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )
      })}

      <button
        onClick={() => openAdd('朝食')}
        className="w-full text-white font-bold rounded-2xl py-3.5 mb-4 shadow-sm"
        style={{ background: ORANGE }}
      >
        ＋ 食事を記録
      </button>

      {items.length === 0 && dayTotal && (
        <p className="text-xs text-slate-400 mb-3">この日は合計のみ記録されています（明細なし）。</p>
      )}

      {/* 手入力の合計調整 */}
      <details className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4">
        <summary className="text-sm font-bold text-slate-500 cursor-pointer">手入力で合計を調整</summary>
        <form onSubmit={saveManual} className="grid grid-cols-4 gap-2 text-sm mt-3">
          {[
            ['calories', 'kcal'],
            ['protein', 'P (g)'],
            ['fat', 'F (g)'],
            ['carbs', 'C (g)'],
          ].map(([key, label]) => (
            <label key={key} className="block">
              <span className="text-xs text-slate-400 font-bold">{label}</span>
              <input
                className="w-full border border-black/10 rounded-2xl px-3 py-2"
                inputMode="decimal"
                value={manual[key]}
                onChange={(e) => setManual((m) => ({ ...m, [key]: e.target.value }))}
              />
            </label>
          ))}
          <button type="submit" className="col-span-4 bg-slate-700 text-white font-bold rounded-2xl py-2">
            合計を保存
          </button>
          <p className="col-span-4 text-xs text-slate-400">明細がある日に使うと、その日の合計だけを上書きします（明細は残ります）。</p>
        </form>
      </details>
      {message && <p className="text-sm text-slate-600 mb-4">{message}</p>}

      {/* 量指定シート */}
      {amount && (
        <AmountSheet
          key={`${amount.mode}-${amount.itemId || amount.source.name}`}
          target={amount}
          onClose={() => setAmount(null)}
          onSaved={() => {
            setAmount(null)
            loadDay(date)
          }}
          onDelete={amount.mode === 'edit' ? () => deleteItem(amount.initItem) : null}
          date={date}
        />
      )}
    </Layout>
  )
}
