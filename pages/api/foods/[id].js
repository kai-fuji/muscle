// pages/api/foods/[id].js - 食品の更新・削除
import { getDb } from '../../../lib/db'
import { requireAuth } from '../../../lib/auth'

function num(v) {
  if (v === undefined || v === null || v === '') return null
  const n = parseFloat(v)
  return Number.isNaN(n) ? null : n
}

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return
  const db = await getDb()
  const id = parseInt(req.query.id, 10)
  if (!id) return res.status(400).json({ error: 'idが不正です' })

  if (req.method === 'PUT') {
    try {
      const b = req.body || {}
      if (!b.name || String(b.name).trim() === '') {
        return res.status(400).json({ error: '名前は必須です' })
      }
      const jan = b.jan_code ? String(b.jan_code).replace(/[^0-9]/g, '') : null
      if (jan && !/^[0-9]{8,13}$/.test(jan)) {
        return res.status(400).json({ error: 'JANコードは8〜13桁の数字です' })
      }
      const basis = b.basis === 'package' ? 'package' : 'per100g'
      await db.execute({
        sql: `UPDATE foods SET
          jan_code = ?, name = ?, brand = ?, basis = ?, amount_g = ?,
          calories = ?, protein = ?, fat = ?, carbs = ?, sugar = ?, fiber = ?,
          source = ?, memo = ?, image_url = COALESCE(?, image_url), updated_at = datetime('now')
          WHERE id = ?`,
        args: [
          jan,
          String(b.name).trim(),
          b.brand ? String(b.brand) : '',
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
          id,
        ],
      })
      if (b.image_url) {
        await db.execute({
          sql: 'INSERT OR REPLACE INTO food_images (food_id, data) VALUES (?, ?)',
          args: [id, String(b.image_url)],
        })
      }
      return res.status(200).json({ ok: true })
    } catch (error) {
      if (String(error.message || '').includes('UNIQUE')) {
        return res.status(409).json({ error: 'そのJANコードは登録済みです' })
      }
      console.error('Error updating food:', error)
      return res.status(500).json({ error: '保存に失敗しました' })
    }
  }

  if (req.method === 'DELETE') {
    try {
      await db.execute({ sql: 'DELETE FROM foods WHERE id = ?', args: [id] })
      await db.execute({ sql: 'DELETE FROM food_images WHERE food_id = ?', args: [id] })
      return res.status(200).json({ ok: true })
    } catch (error) {
      console.error('Error deleting food:', error)
      return res.status(500).json({ error: '削除に失敗しました' })
    }
  }

  return res.status(405).json({ error: 'Method not allowed' })
}
