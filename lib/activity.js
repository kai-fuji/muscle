// lib/activity.js - 歩数連動の目標カロリー計算（栄養画面・歩数ページ共通）
// 推定消費（TDEE）= 基礎代謝×1.2（生活基礎分）＋ 歩数分 ＋ トレーニング分
//   歩数分: 平均歩数 × 歩行コスト。平均は平日／休日に分け、前日までの14日から対象日と同じ区分の日だけを平均する。歩行の正味コスト 0.53 kcal/kg/km、歩幅 0.7m で換算。
//   トレーニング分: セット・レップ方式（/api/steps が種目・セット・レップから計算。無い場合は +200 固定）
// 目標 = 推定消費 ＋ フェーズ調整（減量期 -250 / 維持期 0 / 増量期 +250）
//   減量期の -250 は「週 -0.23kg ペース」に必要な赤字（0.23kg ≒ 1,770kcal/週 ≒ 253kcal/日）。
export const GOALS_KEY = 'mv3-nutrition-goals-v2'
export const PHASE_DELTA = { cut: -350, maintain: 0, bulk: 250 } // cut は 2026-12-02 決定の -350 kcal/日（実測維持 約2,000kcal に対して）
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

export function avgStepsKindLabel(kind) {
  if (kind === 'weekend') return '休日の平均'
  if (kind === 'weekday') return '平日の平均'
  return '歩数平均'
}

// 1歩あたりの歩行カロリー（kcal/歩）
export function kcalPerStep(weightKg) {
  return (WALK_COST * weightKg * STRIDE_M) / 1000
}

// 材料 → 推定消費と内訳。材料不足なら null。
// トレーニング分は ctx.trainingKcal（セット・レップ方式で計算済み）があればそれを使い、
// 無ければ従来の固定値（トレーニング日 +200）にフォールバックする。
export function estimateTdee(ctx) {
  if (!ctx || ctx.bmr == null || ctx.weightKg == null || ctx.avgSteps == null) return null
  const base = Math.round(ctx.bmr * 1.2)
  const stepsKcal = Math.round(ctx.avgSteps * kcalPerStep(ctx.weightKg))
  const trainingKcal = ctx.trainingKcal != null ? ctx.trainingKcal : ctx.trainingToday ? TRAINING_KCAL : 0
  return { base, stepsKcal, trainingKcal, tdee: base + stepsKcal + trainingKcal }
}

export function linkedTarget(ctx, phase) {
  const est = estimateTdee(ctx)
  if (!est) return null
  const delta = PHASE_DELTA[phase] ?? 0
  const target = Math.round((est.tdee + delta) / 10) * 10
  return { ...est, delta, target }
}

// 曜日パターン（減量期専用）: 土・日・月は維持 -100 / 火〜金は維持 -400。
// トレーニング日（土日）とその翌日（月曜＝MPSが高まる期間）にエネルギーを寄せる配分。
// 週平均の赤字は (100×3 + 400×4) / 7 ≒ 271 kcal/日で、従来の -250 とほぼ同じペースになる。
export const PATTERN_HIGH = -200
export const PATTERN_LOW = -500
const PATTERN_HIGH_DOW = new Set([0, 1, 6]) // 日・月・土

export function patternDelta(dateStr) {
  const dow = new Date(`${dateStr}T00:00:00`).getDay()
  return PATTERN_HIGH_DOW.has(dow) ? PATTERN_HIGH : PATTERN_LOW
}

export function patternTarget(ctx, dateStr) {
  const est = estimateTdee(ctx)
  if (!est) return null
  const delta = patternDelta(dateStr)
  const target = Math.round((est.tdee + delta) / 10) * 10
  return { ...est, delta, target }
}

// ---- 履歴シリーズ用ヘルパー（歩数ページの推移グラフ・収支チェック） ----

// rows（date DESC 順）から dateStr 以前で最新、かつ field が入っている行を返す
export function asOfRow(rows, dateStr, field) {
  if (!Array.isArray(rows)) return null
  for (const r of rows) {
    if (r.date <= dateStr && r[field] != null) return r
  }
  return null
}

function bmrForDate(bodyRows, inbodyRows, dateStr) {
  const ib = asOfRow(inbodyRows, dateStr, 'basal_metabolic_rate')
  if (ib) return Number(ib.basal_metabolic_rate)
  const bw = asOfRow(bodyRows, dateStr, 'weight')
  if (!bw) return null
  const w = Number(bw.weight)
  if (bw.body_fat_percentage != null) return Math.round(370 + 21.6 * w * (1 - Number(bw.body_fat_percentage) / 100))
  return Math.round(24 * w)
}

// 日次推定消費のシリーズ。その日の目標計算（平日／休日別の平均ベース）と違い、
// 履歴の検証用なので「その日の実歩数」で計算する。
// trainingKcalMap（セット・レップ方式の日次計算結果）があればそれを使い、
// 無い日は従来の固定値にフォールバックする。
export function buildDailySeries(days, trainingDates, bodyRows, inbodyRows, trainingKcalMap) {
  return (days || []).map((d) => {
    const bw = asOfRow(bodyRows, d.date, 'weight')
    const weightKg = bw ? Number(bw.weight) : null
    const bmr = bmrForDate(bodyRows, inbodyRows, d.date)
    const base = bmr != null ? Math.round(bmr * 1.2) : null
    const stepsKcal = weightKg != null ? Math.round(d.steps * kcalPerStep(weightKg)) : null
    const trainingKcal =
      trainingKcalMap && trainingKcalMap[d.date] != null
        ? trainingKcalMap[d.date]
        : trainingDates && trainingDates.has(d.date)
          ? TRAINING_KCAL
          : 0
    const tdee = base != null && stepsKcal != null ? base + stepsKcal + trainingKcal : null
    return { date: d.date, steps: d.steps, distance_m: d.distance_m, weightKg, bmr, base, stepsKcal, trainingKcal, tdee }
  })
}

// 期間内 [from, to] の体重・体脂肪量の平均（境界の比較用）
export function avgBodyInWindow(bodyRows, from, to) {
  const inWin = (bodyRows || []).filter((r) => r.date >= from && r.date <= to && r.weight != null)
  if (!inWin.length) return null
  const weight = inWin.reduce((s, r) => s + Number(r.weight), 0) / inWin.length
  const fatEntries = inWin.filter((r) => r.body_fat_percentage != null)
  const fatMass = fatEntries.length
    ? fatEntries.reduce((s, r) => s + (Number(r.weight) * Number(r.body_fat_percentage)) / 100, 0) / fatEntries.length
    : null
  return { weight, fatMass, n: inWin.length, fatN: fatEntries.length }
}
