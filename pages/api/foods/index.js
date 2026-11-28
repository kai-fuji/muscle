// pages/api/foods/index.js - 食品の一覧・検索・登録
// GET  ?q=名前の一部  / ?jan=JANコード（完全一致で1件検索）
// POST 食品を1件登録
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

  if (req.method === 'GET') {
    try {
      const { q, jan } = req.query
      let result
      if (jan) {
        result = await db.execute({
          sql: 'SELECT * FROM foods WHERE jan_code = ?',
          args: [String(jan)],
        })
      } else if (q) {
        result = await db.execute({
          sql: 'SELECT * FROM foods WHERE name LIKE ? OR brand LIKE ? ORDER BY name LIMIT 60',
          args: [`%${q}%`, `%${q}%`],
        })
      } else {
        result = await db.execute('SELECT * FROM foods WHERE id > 0 ORDER BY id DESC LIMIT 60')
      }
      return res.status(200).json(result.rows || [])
    } catch (error) {
      console.error('Error fetching foods:', error)
      return res.status(500).json({ error: 'データの取得に失敗しました' })
    }
  }

  if (req.method === 'POST') {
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
      const result = await db.execute({
        sql: `INSERT INTO foods
          (jan_code, name, brand, basis, amount_g, calories, protein, fat, carbs, sugar, fiber, source, memo, image_url)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        ],
      })
      return res.status(200).json({ ok: true, id: Number(result.lastInsertRowid) })
    } catch (error) {
      if (String(error.message || '').includes('UNIQUE')) {
        return res.status(409).json({ error: 'そのJANコードは登録済みです' })
      }
      console.error('Error creating food:', error)
      return res.status(500).json({ error: '保存に失敗しました' })
    }
  }

  return res.status(405).json({ error: 'Method not allowed' })
}
