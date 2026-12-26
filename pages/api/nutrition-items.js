// pages/api/nutrition-items.js - 栄養アイテム（カロミル式の食事明細）
// GET    ?date=YYYY-MM-DD  その日のアイテム一覧
// GET    ?history=1&limit=N 履歴（同一 name+brand の最新を直近N件、既定30・最大300）
// POST   1件追加 {date, meal, food_id, name, brand, jan_code, base_label, base_g, grams, percent, calories, protein, fat, carbs}
// PUT    {id, grams, percent, calories, protein, fat, carbs, meal?} 量・栄養素の更新
// DELETE ?id= / {id}       1件削除
// 追加・変更・削除のたびに、その日の nutrition 日次行を nutrition_items の合計で再計算して同期する
// （ダッシュボード等の既存集計が nutrition テーブルを見るため）。アイテム0件の日は nutrition 行も消す。
import { getDb } from '../../lib/db'
import { requireAuth } from '../../lib/auth'
import { runElecomSync } from '../../lib/elecom-sync-run'

const MEALS = ['朝食', '昼食', '夕食', '間食']

function num(v, fallback = 0) {
  if (v === undefined || v === null || v === '') return fallback
  const n = parseFloat(v)
  return Number.isNaN(n) ? fallback : n
}

function round1(v) {
  return Math.round((v || 0) * 10) / 10
}

async function syncDayTotal(db, date) {
  const result = await db.execute({
    sql: `SELECT COUNT(*) AS cnt,
            COALESCE(SUM(calories), 0) AS calories,
            COALESCE(SUM(protein), 0) AS protein,
            COALESCE(SUM(fat), 0) AS fat,
            COALESCE(SUM(carbs), 0) AS carbs
          FROM nutrition_items WHERE date = ?`,
    args: [date],
  })
  const row = result.rows[0]
  await db.execute({ sql: 'DELETE FROM nutrition WHERE date = ?', args: [date] })
  if (!row || !row.cnt) return
  const time = new Date().toTimeString().slice(0, 8)
  await db.execute({
    sql: `INSERT INTO nutrition (date, time, meal, calories, protein, fat, carbs, fiber)
          VALUES (?, ?, '食事', ?, ?, ?, ?, 0)`,
    args: [
      date,
      time,
      Math.round(row.calories || 0),
      round1(row.protein),
      round1(row.fat),
      round1(row.carbs),
    ],
  })
}

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return
  const db = await getDb()

  if (req.method === 'GET') {
    try {
      if (req.query.history) {
        // 同一 name+brand の最新アイテムを新しい順に最大 limit 件
        const limit = Math.min(300, Math.max(1, parseInt(req.query.limit, 10) || 30))
        const result = await db.execute({
          sql: `SELECT ni.id, ni.date, ni.meal, ni.food_id, ni.name, ni.brand, ni.jan_code,
            ni.base_label, ni.base_g, ni.grams, ni.percent, ni.calories, ni.protein,
            ni.fat, ni.carbs, ni.created_at,
            CASE WHEN fi.food_id IS NOT NULL THEN 1 ELSE 0 END AS has_image
          FROM nutrition_items ni
          LEFT JOIN food_images fi ON fi.food_id = ni.food_id
          JOIN (
            SELECT name, COALESCE(brand, '') AS brand, MAX(id) AS max_id
            FROM nutrition_items
            GROUP BY name, COALESCE(brand, '')
          ) latest ON ni.id = latest.max_id
          ORDER BY ni.date DESC, ni.id DESC
          LIMIT ?`,
          args: [limit],
        })
        return res.status(200).json(result.rows || [])
      }
      const date = req.query.date
      if (!date) return res.status(400).json({ error: '日付が指定されていません' })
      const result = await db.execute({
        sql: `SELECT ni.id, ni.date, ni.meal, ni.food_id, ni.name, ni.brand, ni.jan_code,
            ni.base_label, ni.base_g, ni.grams, ni.percent, ni.calories, ni.protein,
            ni.fat, ni.carbs, ni.created_at,
            CASE WHEN fi.food_id IS NOT NULL THEN 1 ELSE 0 END AS has_image
          FROM nutrition_items ni
          LEFT JOIN food_images fi ON fi.food_id = ni.food_id
          WHERE ni.date = ? ORDER BY ni.id ASC`,
        args: [date],
      })
      return res.status(200).json(result.rows || [])
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: 'データの取得に失敗しました' })
    }
  }

  if (req.method === 'POST') {
    try {
      const b = req.body || {}
      if (!b.date || !b.name || String(b.name).trim() === '') {
        return res.status(400).json({ error: '日付と食品名が必要です' })
      }
      const meal = MEALS.includes(b.meal) ? b.meal : '朝食'
      const result = await db.execute({
        sql: `INSERT INTO nutrition_items
          (date, meal, food_id, name, brand, jan_code, base_label, base_g, grams, percent, calories, protein, fat, carbs)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          b.date,
          meal,
          b.food_id ? parseInt(b.food_id, 10) : null,
          String(b.name).trim(),
          b.brand ? String(b.brand) : '',
          b.jan_code ? String(b.jan_code) : null,
          b.base_label ? String(b.base_label) : '',
          b.base_g === undefined || b.base_g === null || b.base_g === '' ? null : num(b.base_g),
          b.grams === undefined || b.grams === null || b.grams === '' ? null : num(b.grams),
          b.percent === undefined || b.percent === null || b.percent === '' ? null : num(b.percent),
          num(b.calories),
          num(b.protein),
          num(b.fat),
          num(b.carbs),
        ],
      })
      await syncDayTotal(db, b.date)
      // 朝食を記録したタイミングでエレコム同期を回す（その日の朝測定が
      // まだ無い時だけ。失敗しても食事記録は成功として返す）
      if (meal === '朝食') {
        try {
          const has = await db.execute({
            sql: "SELECT id FROM elecom_data WHERE measured_at LIKE ? AND CAST(substr(measured_at, 12, 2) AS INTEGER) < 12 LIMIT 1",
            args: [`${b.date}%`],
          })
          if (!has.rows || has.rows.length === 0) {
            await runElecomSync(db)
          }
        } catch (e) {
          console.error('elecom sync on breakfast failed')
        }
      }
      return res.status(200).json({ ok: true, id: Number(result.lastInsertRowid) })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: '保存に失敗しました' })
    }
  }

  if (req.method === 'PUT') {
    try {
      const b = req.body || {}
      const id = parseInt(b.id, 10)
      if (!id) return res.status(400).json({ error: 'idが不正です' })
      const cur = await db.execute({ sql: 'SELECT * FROM nutrition_items WHERE id = ?', args: [id] })
      const item = cur.rows && cur.rows[0]
      if (!item) return res.status(404).json({ error: '対象が見つかりません' })
      await db.execute({
        sql: `UPDATE nutrition_items SET
            meal = ?, grams = ?, percent = ?, calories = ?, protein = ?, fat = ?, carbs = ?
          WHERE id = ?`,
        args: [
          MEALS.includes(b.meal) ? b.meal : item.meal,
          b.grams === undefined ? item.grams : b.grams === null || b.grams === '' ? null : num(b.grams),
          b.percent === undefined ? item.percent : b.percent === null || b.percent === '' ? null : num(b.percent),
          b.calories === undefined ? item.calories : num(b.calories),
          b.protein === undefined ? item.protein : num(b.protein),
          b.fat === undefined ? item.fat : num(b.fat),
          b.carbs === undefined ? item.carbs : num(b.carbs),
          id,
        ],
      })
      await syncDayTotal(db, item.date)
      return res.status(200).json({ ok: true })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: '更新に失敗しました' })
    }
  }

  if (req.method === 'DELETE') {
    try {
      const id = parseInt(req.query.id || (req.body && req.body.id), 10)
      if (!id) return res.status(400).json({ error: 'idが不正です' })
      const cur = await db.execute({ sql: 'SELECT date FROM nutrition_items WHERE id = ?', args: [id] })
      const item = cur.rows && cur.rows[0]
      await db.execute({ sql: 'DELETE FROM nutrition_items WHERE id = ?', args: [id] })
      if (item) await syncDayTotal(db, item.date)
      return res.status(200).json({ ok: true })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: '削除に失敗しました' })
    }
  }

  return res.status(405).json({ error: 'Method not allowed' })
}
