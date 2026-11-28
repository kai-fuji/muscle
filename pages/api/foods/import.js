// pages/api/foods/import.js - 種データの一括取り込み
// POST { foods: [ {name, jan_code?, brand?, basis?, amount_g?, calories, protein, fat, carbs, sugar?, fiber?, source?, memo?}, ... ] }
// jan_code がある物は JAN で、ない物は 名前+メーカー で既存チェックし、あれば更新・なければ追加（upsert）
import { getDb } from '../../../lib/db'
import { requireAuth } from '../../../lib/auth'

function num(v) {
  if (v === undefined || v === null || v === '') return null
  const n = parseFloat(v)
  return Number.isNaN(n) ? null : n
}

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  const db = await getDb()
  const list = (req.body && req.body.foods) || []
  if (!Array.isArray(list) || list.length === 0) {
    return res.status(400).json({ error: 'foods の配列が必要です' })
  }

  let inserted = 0
  let updated = 0
  let skipped = 0

  for (const b of list) {
    try {
      if (!b.name || String(b.name).trim() === '') {
        skipped++
        continue
      }
      const name = String(b.name).trim()
      const brand = b.brand ? String(b.brand) : ''
      const jan = b.jan_code ? String(b.jan_code).replace(/[^0-9]/g, '') || null : null
      const basis = b.basis === 'package' ? 'package' : 'per100g'
      const values = [
        basis,
        num(b.amount_g),
        num(b.calories) ?? 0,
        num(b.protein) ?? 0,
        num(b.fat) ?? 0,
        num(b.carbs) ?? 0,
        num(b.sugar),
        num(b.fiber),
        b.source ? String(b.source) : 'manual',
        b.memo ? String(b.memo) : '',
        b.image_url ? String(b.image_url) : null,
      ]

      let existing = null
      if (jan) {
        const r = await db.execute({ sql: 'SELECT id FROM foods WHERE jan_code = ?', args: [jan] })
        existing = r.rows[0] || null
      } else {
        const r = await db.execute({
          sql: 'SELECT id FROM foods WHERE name = ? AND brand = ?',
          args: [name, brand],
        })
        existing = r.rows[0] || null
      }

      if (existing) {
        await db.execute({
          sql: `UPDATE foods SET name = ?, brand = ?, basis = ?, amount_g = ?,
            calories = ?, protein = ?, fat = ?, carbs = ?, sugar = ?, fiber = ?,
            source = ?, memo = ?, image_url = COALESCE(?, image_url), updated_at = datetime('now') WHERE id = ?`,
          args: [name, brand, ...values, existing.id],
        })
        updated++
      } else {
        await db.execute({
          sql: `INSERT INTO foods
            (jan_code, name, brand, basis, amount_g, calories, protein, fat, carbs, sugar, fiber, source, memo, image_url)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [jan, name, brand, ...values],
        })
        inserted++
      }
    } catch (error) {
      console.error('import item failed:', error)
      skipped++
    }
  }

  return res.status(200).json({ ok: true, inserted, updated, skipped })
}
