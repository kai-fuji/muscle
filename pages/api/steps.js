// pages/api/steps.js - 日次歩数（Apple Health から同期）
// GET  ?from=YYYY-MM-DD&to=YYYY-MM-DD → { days: [{date, steps, distance_m, active_kcal}], training_dates: [...] }
// POST { days: [{date, steps, distance_m?, active_kcal?}, ...] } または { date, steps, ... } → 一括 upsert
import { getDb } from '../../lib/db'
import { requireAuth } from '../../lib/auth'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function shiftDate(dateStr, delta) {
  const d = new Date(`${dateStr}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + delta)
  return d.toISOString().slice(0, 10)
}

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return
  const db = await getDb()

  if (req.method === 'GET') {
    try {
      const today = new Date().toISOString().slice(0, 10)
      const to = DATE_RE.test(req.query.to || '') ? req.query.to : today
      const from = DATE_RE.test(req.query.from || '') ? req.query.from : shiftDate(to, -89)
      const result = await db.execute({
        sql: 'SELECT date, steps, distance_m, active_kcal FROM daily_steps WHERE date >= ? AND date <= ? ORDER BY date ASC',
        args: [from, to],
      })
      const training = await db.execute({
        sql: 'SELECT DISTINCT date FROM training WHERE date >= ? AND date <= ? ORDER BY date ASC',
        args: [from, to],
      })
      return res.status(200).json({
        days: result.rows || [],
        training_dates: (training.rows || []).map((r) => r.date),
      })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: '歩数データの取得に失敗しました' })
    }
  }

  if (req.method === 'POST') {
    try {
      const body = req.body || {}
      const days = Array.isArray(body.days) ? body.days : body.date ? [body] : []
      if (days.length === 0) return res.status(400).json({ error: '登録するデータがありません' })
      if (days.length > 366) return res.status(400).json({ error: '一度に登録できるのは366日分までです' })
      let saved = 0
      for (const d of days) {
        if (!d || !DATE_RE.test(d.date || '')) continue
        const steps = Math.round(Number(d.steps))
        if (!Number.isFinite(steps) || steps < 0) continue
        const distance = d.distance_m == null ? null : Number(d.distance_m)
        const active = d.active_kcal == null ? null : Number(d.active_kcal)
        await db.execute({
          sql: `INSERT INTO daily_steps (date, steps, distance_m, active_kcal, updated_at)
                VALUES (?, ?, ?, ?, datetime('now'))
                ON CONFLICT(date) DO UPDATE SET
                  steps = excluded.steps,
                  distance_m = excluded.distance_m,
                  active_kcal = excluded.active_kcal,
                  updated_at = datetime('now')`,
          args: [d.date, steps, Number.isFinite(distance) ? distance : null, Number.isFinite(active) ? active : null],
        })
        saved++
      }
      return res.status(200).json({ message: '保存しました', saved })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: '歩数データの保存に失敗しました' })
    }
  }

  return res.status(405).json({ error: 'Method not allowed' })
}
