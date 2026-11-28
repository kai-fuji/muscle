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
      // 画像データは含めない（food_images に分離）。有無だけ has_image で返す
      const COLS = `f.id, f.jan_code, f.name, f.brand, f.basis, f.amount_g, f.calories,
        f.protein, f.fat, f.carbs, f.sugar, f.fiber, f.source, f.memo, f.created_at, f.updated_at,
        CASE WHEN fi.food_id IS NOT NULL THEN 1 ELSE 0 END AS has_image`
      const FROM = 'FROM foods f LEFT JOIN food_images fi ON fi.food_id = f.id'
      let result
      if (jan) {
        result = await db.execute({
          sql: `SELECT ${COLS} ${FROM} WHERE f.jan_code = ?`,
          args: [String(jan)],
        })
      } else if (q) {
        result = await db.execute({
          sql: `SELECT ${COLS} ${FROM} WHERE f.name LIKE ? OR f.brand LIKE ? ORDER BY f.name LIMIT 60`,
          args: [`%${q}%`, `%${q}%`],
        })
      } else {
        result = await db.execute(`SELECT ${COLS} ${FROM} WHERE f.id > 0 ORDER BY f.id DESC LIMIT 60`)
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
          (jan_code, name, brand, basis, amount_g, calories, protein, fat, carbs, sugar, fiber, source, memo)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        ],
      })
      const newId = Number(result.lastInsertRowid)
      if (b.image_url) {
        await db.execute({
          sql: 'INSERT OR REPLACE INTO food_images (food_id, data) VALUES (?, ?)',
          args: [newId, String(b.image_url)],
        })
      }
      return res.status(200).json({ ok: true, id: newId })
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
