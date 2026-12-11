// pages/api/nutrition-day.js - 栄養画面の1日分を1リクエストで返す（高速化用）
// GET ?date=YYYY-MM-DD → { items, dayTotal, activity }
//   items:    その日の食事アイテム（/api/nutrition-items?date と同じ形）
//   dayTotal: nutrition テーブルの日次合計（アイテムが無い日のフォールバック用）。無ければ null
//   activity: 歩数連動の目標計算の材料 { avgSteps, avgStepsKind, weightKg, bmr, trainingToday, trainingKcal }
// 以前は画面側で5本のAPI（items / nutrition / steps / body-data全件 / inbody全件）を
// 叩いていて初回表示が遅かったため、サーバー側で並列クエリして1本にまとめた。
// 体重・BMR は「その日以前の最新1件」だけ読む（全件読みはしない）。
import { getDb } from '../../lib/db'
import { requireAuth } from '../../lib/auth'
import { trainingKcalForSets } from './steps'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function shiftDate(dateStr, delta) {
  const d = new Date(`${dateStr}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + delta)
  return d.toISOString().slice(0, 10)
}

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  const date = req.query.date
  if (!DATE_RE.test(date || '')) return res.status(400).json({ error: '日付が指定されていません' })

  const db = await getDb()
  try {
    const from14 = shiftDate(date, -14)
    const [itemsRes, totalRes, stepsRes, trainingRes, bodyRes, inbodyRes] = await Promise.all([
      db.execute({
        sql: `SELECT ni.id, ni.date, ni.meal, ni.food_id, ni.name, ni.brand, ni.jan_code,
            ni.base_label, ni.base_g, ni.grams, ni.percent, ni.calories, ni.protein,
            ni.fat, ni.carbs, ni.created_at,
            CASE WHEN fi.food_id IS NOT NULL THEN 1 ELSE 0 END AS has_image
          FROM nutrition_items ni
          LEFT JOIN food_images fi ON fi.food_id = ni.food_id
          WHERE ni.date = ? ORDER BY ni.id ASC`,
        args: [date],
      }),
      db.execute({
        sql: 'SELECT calories, protein, fat, carbs FROM nutrition WHERE date = ?',
        args: [date],
      }),
      db.execute({
        sql: 'SELECT date, steps FROM daily_steps WHERE date >= ? AND date <= ? ORDER BY date ASC',
        args: [from14, date],
      }),
      db.execute({
        sql: 'SELECT exercise, reps FROM training WHERE date = ?',
        args: [date],
      }),
      db.execute({
        sql: `SELECT weight, body_fat FROM body_data
              WHERE date <= ? AND weight IS NOT NULL ORDER BY date DESC LIMIT 1`,
        args: [date],
      }),
      db.execute({
        sql: `SELECT basal_metabolic_rate FROM inbody_data
              WHERE date <= ? AND basal_metabolic_rate IS NOT NULL ORDER BY date DESC LIMIT 1`,
        args: [date],
      }),
    ])

    const items = itemsRes.rows || []
    const totalRows = totalRes.rows || []
    const dayTotal = totalRows.length
      ? {
          calories: totalRows.reduce((s, r) => s + (r.calories || 0), 0),
          protein: totalRows.reduce((s, r) => s + (r.protein || 0), 0),
          fat: totalRows.reduce((s, r) => s + (r.fat || 0), 0),
          carbs: totalRows.reduce((s, r) => s + (r.carbs || 0), 0),
        }
      : null

    // ---- 歩数連動の材料（旧 lib/activity.js fetchActivityContext と同じ計算） ----
    const bodyRow = bodyRes.rows && bodyRes.rows[0]
    const weightKg = bodyRow ? Number(bodyRow.weight) : null
    const bodyFat = bodyRow && bodyRow.body_fat != null ? Number(bodyRow.body_fat) : null

    const inbodyRow = inbodyRes.rows && inbodyRes.rows[0]
    let bmr = inbodyRow ? Number(inbodyRow.basal_metabolic_rate) : null
    if (bmr == null && weightKg != null) {
      // InBodyのBMRが無い場合は除脂肪体重からの推定（Katch-McArdle式）
      if (bodyFat != null) bmr = Math.round(370 + 21.6 * weightKg * (1 - bodyFat / 100))
      else bmr = Math.round(24 * weightKg)
    }

    const byDate = new Map((stepsRes.rows || []).map((d) => [d.date, d.steps]))
    // 歩数平均は平日／休日で分け、前日までの14日から同じ区分の日だけを平均する
    const isWeekendDow = (dow) => dow === 0 || dow === 6
    const targetIsWeekend = isWeekendDow(new Date(`${date}T00:00:00Z`).getUTCDay())
    const prev14 = []
    for (let i = 1; i <= 14; i++) {
      const ds = shiftDate(date, -i)
      const s = byDate.get(ds)
      if (s != null) prev14.push({ steps: s, weekend: isWeekendDow(new Date(`${ds}T00:00:00Z`).getUTCDay()) })
    }
    const sameKind = prev14.filter((x) => x.weekend === targetIsWeekend)
    let avgSteps = null
    let avgStepsKind = null
    if (sameKind.length >= 3) {
      avgSteps = Math.round(sameKind.reduce((a, b) => a + b.steps, 0) / sameKind.length)
      avgStepsKind = targetIsWeekend ? 'weekend' : 'weekday'
    } else if (prev14.length >= 3) {
      avgSteps = Math.round(prev14.reduce((a, b) => a + b.steps, 0) / prev14.length)
      avgStepsKind = 'all'
    }

    const trainingSets = trainingRes.rows || []
    const activity = {
      avgSteps,
      avgStepsKind,
      weightKg,
      bmr,
      trainingToday: trainingSets.length > 0,
      trainingKcal: trainingSets.length ? trainingKcalForSets(trainingSets) : null,
    }

    return res.status(200).json({ items, dayTotal, activity })
  } catch (error) {
    console.error(error)
    return res.status(500).json({ error: 'データの取得に失敗しました' })
  }
}
