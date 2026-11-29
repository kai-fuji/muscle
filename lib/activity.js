// lib/activity.js - 歩数連動の目標カロリー計算（栄養画面・歩数ページ共通）
// 推定消費（TDEE）= 基礎代謝×1.2（生活基礎分）＋ 歩数分 ＋ トレーニング分
//   歩数分: 直近7日の平均歩数 × 歩行コスト。歩行の正味コスト 0.53 kcal/kg/km、歩幅 0.7m で換算。
//   トレーニング分: その日にトレーニング記録があれば +200 kcal（ダンベル中心・約75分の実測ベース推定）
// 目標 = 推定消費 ＋ フェーズ調整（減量期 -250 / 維持期 0 / 増量期 +250）
//   減量期の -250 は「週 -0.23kg ペース」に必要な赤字（0.23kg ≒ 1,770kcal/週 ≒ 253kcal/日）。
import { api } from './client'

export const GOALS_KEY = 'mv3-nutrition-goals-v2'
export const PHASE_DELTA = { cut: -250, maintain: 0, bulk: 250 }
export const PHASE_LABEL = { cut: '減量期', maintain: '維持期', bulk: '増量期' }
export const TRAINING_KCAL = 200
export const STRIDE_M = 0.7
export const WALK_COST = 0.53 // kcal/kg/km（正味）

export function loadGoalsSettings() {
  try {
    return JSON.parse(localStorage.getItem(GOALS_KEY) || 'null') || {}
  } catch {
    return {}
  }
}

export function saveGoalsSettings(patch) {
  try {
    const cur = loadGoalsSettings()
    localStorage.setItem(GOALS_KEY, JSON.stringify({ ...cur, ...patch }))
  } catch {}
}

export function shiftDateStr(dateStr, delta) {
  const d = new Date(`${dateStr}T00:00:00`)
  d.setDate(d.getDate() + delta)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

// 1歩あたりの歩行カロリー（kcal/歩）
export function kcalPerStep(weightKg) {
  return (WALK_COST * weightKg * STRIDE_M) / 1000
}

// dateStr の日の目標計算に必要な材料を集める。
// 歩数平均は「その日の前日までの直近7日」で見る（当日の歩数は未確定なため）。
export async function fetchActivityContext(dateStr) {
  const from = shiftDateStr(dateStr, -14)
  const [stepsRes, bodyRes, inbodyRes] = await Promise.all([
    api(`/api/steps?from=${from}&to=${dateStr}`),
    api('/api/body-data'),
    api('/api/inbody'),
  ])
  if (!stepsRes.ok) throw new Error('steps fetch failed')
  const stepsData = await stepsRes.json()
  const days = stepsData.days || []
  const trainingDates = new Set(stepsData.training_dates || [])

  let weightKg = null
  let bodyFat = null
  if (bodyRes.ok) {
    const rows = await bodyRes.json()
    const past = rows.filter((r) => r.date <= dateStr && r.weight != null)
    if (past.length) {
      weightKg = Number(past[0].weight) // APIは date DESC 順
      bodyFat = past[0].body_fat_percentage != null ? Number(past[0].body_fat_percentage) : null
    }
  }

  let bmr = null
  if (inbodyRes.ok) {
    const rows = await inbodyRes.json()
    const past = rows
      .filter((r) => r.date <= dateStr && r.basal_metabolic_rate != null)
      .sort((a, b) => (a.date < b.date ? 1 : -1))
    if (past.length) bmr = Number(past[0].basal_metabolic_rate)
  }
  if (bmr == null && weightKg != null) {
    // InBodyのBMRが無い場合は除脂肪体重からの推定（Katch-McArdle式）
    if (bodyFat != null) bmr = Math.round(370 + 21.6 * weightKg * (1 - bodyFat / 100))
    else bmr = Math.round(24 * weightKg)
  }

  const byDate = new Map(days.map((d) => [d.date, d.steps]))
  const last7 = []
  for (let i = 1; i <= 7; i++) {
    const s = byDate.get(shiftDateStr(dateStr, -i))
    if (s != null) last7.push(s)
  }
  let avgSteps = null
  if (last7.length >= 3) {
    avgSteps = Math.round(last7.reduce((a, b) => a + b, 0) / last7.length)
  } else {
    const last14 = []
    for (let i = 1; i <= 14; i++) {
      const s = byDate.get(shiftDateStr(dateStr, -i))
      if (s != null) last14.push(s)
    }
    if (last14.length >= 3) avgSteps = Math.round(last14.reduce((a, b) => a + b, 0) / last14.length)
  }

  return {
    days,
    trainingDates,
    weightKg,
    bmr,
    avgSteps,
    todaySteps: byDate.get(dateStr) ?? null,
    trainingToday: trainingDates.has(dateStr),
  }
}

// 材料 → 推定消費と内訳。材料不足なら null。
export function estimateTdee(ctx) {
  if (!ctx || ctx.bmr == null || ctx.weightKg == null || ctx.avgSteps == null) return null
  const base = Math.round(ctx.bmr * 1.2)
  const stepsKcal = Math.round(ctx.avgSteps * kcalPerStep(ctx.weightKg))
  const trainingKcal = ctx.trainingToday ? TRAINING_KCAL : 0
  return { base, stepsKcal, trainingKcal, tdee: base + stepsKcal + trainingKcal }
}

export function linkedTarget(ctx, phase) {
  const est = estimateTdee(ctx)
  if (!est) return null
  const delta = PHASE_DELTA[phase] ?? 0
  const target = Math.round((est.tdee + delta) / 10) * 10
  return { ...est, delta, target }
}
