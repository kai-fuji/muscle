// pages/api/dashboard.js - ダッシュボード用サマリー
import { getDb } from '../../lib/db'
import { requireAuth } from '../../lib/auth'

function todayStr() {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  const db = await getDb()
  try {
    const today = todayStr()
    const monthPrefix = today.slice(0, 7)

    const latestBody = await db.execute(
      'SELECT date, weight, body_fat as body_fat_percentage FROM body_data ORDER BY date DESC LIMIT 1'
    )
    const monthBody = await db.execute({
      sql: 'SELECT date, weight, body_fat as body_fat_percentage FROM body_data WHERE date LIKE ? ORDER BY date ASC',
      args: [`${monthPrefix}%`],
    })
    const monthNutrition = await db.execute({
      sql: `SELECT date, SUM(calories) as calories, SUM(protein) as protein, SUM(fat) as fat, SUM(carbs) as carbs
            FROM nutrition WHERE date LIKE ? GROUP BY date ORDER BY date ASC`,
      args: [`${monthPrefix}%`],
    })
    const todayNutritionRows = (monthNutrition.rows || []).filter((r) => r.date === today)
    const trainingDays = await db.execute({
      sql: `SELECT COUNT(DISTINCT date) as days FROM training
            WHERE substr(date, 1, 7) = ?`,
      args: [monthPrefix],
    })
    const recentTraining = await db.execute(
      'SELECT * FROM training ORDER BY date DESC, time DESC LIMIT 10'
    )
    const topExercises = await db.execute(`
      SELECT exercise, COUNT(*) as total_sets FROM training
      GROUP BY exercise ORDER BY total_sets DESC LIMIT 5
    `)

    const bodyRows = monthBody.rows || []
    const weightChange =
      bodyRows.length >= 2 ? bodyRows[bodyRows.length - 1].weight - bodyRows[0].weight : null
    const nutRows = monthNutrition.rows || []
    const avgCalories = nutRows.length
      ? Math.round(nutRows.reduce((s, r) => s + (r.calories || 0), 0) / nutRows.length)
      : null

    return res.status(200).json({
      today,
      latestBody: latestBody.rows[0] || null,
      month: {
        weightChange,
        avgCalories,
        trainingDays: trainingDays.rows[0]?.days || 0,
        nutritionDays: nutRows.length,
      },
      todayNutrition: todayNutritionRows[0] || null,
      recentTraining: recentTraining.rows || [],
      topExercises: topExercises.rows || [],
    })
  } catch (error) {
    console.error(error)
    return res.status(500).json({ error: 'データの取得に失敗しました' })
  }
}
