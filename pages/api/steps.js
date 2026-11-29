// pages/api/steps.js - 日次歩数（Apple Health から同期）
// GET  ?from=YYYY-MM-DD&to=YYYY-MM-DD → { days: [{date, steps, distance_m, active_kcal}], training_dates: [...] }
// POST { days: [{date, steps, distance_m?, active_kcal?}, ...] } または { date, steps, ... } → 一括 upsert
import { getDb } from '../../lib/db'
import { requireAuth } from '../../lib/auth'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

// トレーニング消費（セット・レップ方式）
// 種目の大きさで「1セット単価」を持ち、レップ数で補正する（12回を基準、0.7〜1.4倍）。
// 休憩時間は見ないので、インターバルのばらつきに影響されない。
export function exerciseSetKcal(name) {
  if (/レイズ|カール/.test(name)) return 13 // 小: 単関節・小筋群
  if (/プレス|スクワット|デッドリフト|ベントオーバー|ローイング/.test(name)) return 24 // 大: 多関節・大筋群
  return 16 // 中: その他（エクステンション、腹筋など）
}

export function trainingKcalForSets(sets) {
  // sets: [{exercise, reps}]
  let total = 0
  for (const s of sets) {
    const reps = s.reps == null ? 12 : Number(s.reps)
    const factor = Math.min(1.4, Math.max(0.7, reps / 12))
    total += exerciseSetKcal(s.exercise) * factor
  }
  return Math.round(total)
}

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
      // トレーニング消費（セット・レップ方式）を日ごとに計算する。
      // training テーブルは行数が多い範囲を一括で読むと極端に遅くなるため、
      // 月ごとに小分けして並列に読む（/api/training の全件読みと同じ方式）。
      const windows = []
      {
        let cur = from
        while (cur <= to) {
          const [y, m] = cur.split('-').map(Number)
          const endOfMonth = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
          const wEnd = endOfMonth < to ? endOfMonth : to
          windows.push([cur, wEnd])
          cur = shiftDate(wEnd, 1)
        }
      }
      const chunkResults = await Promise.all(
        windows.map(([f, t]) =>
          db.execute({
            sql: 'SELECT date, exercise, reps FROM training WHERE date >= ? AND date <= ?',
            args: [f, t],
          })
        )
      )
      const byDate = new Map()
      for (const cr of chunkResults) {
        for (const r of cr.rows || []) {
          if (!byDate.has(r.date)) byDate.set(r.date, [])
          byDate.get(r.date).push(r)
        }
      }
      const training_kcal = {}
      for (const [d, sets] of byDate) training_kcal[d] = trainingKcalForSets(sets)
      return res.status(200).json({
        days: result.rows || [],
        training_dates: [...byDate.keys()].sort(),
        training_kcal,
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
