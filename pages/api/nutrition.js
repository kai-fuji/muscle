// pages/api/nutrition.js - v1互換
// PUT はその日の既存レコードを消してから1件入れ直す（日次合計の保存用）
import { getDb } from '../../lib/db'
import { requireAuth } from '../../lib/auth'

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return
  const db = await getDb()

  if (req.method === 'GET') {
    try {
      // ?from=&to= があれば期間内の日次合計（歩数ページの収支チェック用）。
      // ?date= があれば当日分だけ（栄養画面の当日読み込み用）。
      // なければ全履歴（AI解析・分析画面が使う）。
      const { date, from, to } = req.query
      if (from && to) {
        const result = await db.execute({
          sql: `SELECT date, SUM(calories) AS calories, SUM(protein) AS protein, SUM(fat) AS fat, SUM(carbs) AS carbs
                FROM nutrition WHERE date >= ? AND date <= ? GROUP BY date ORDER BY date ASC`,
          args: [from, to],
        })
        return res.status(200).json(result.rows || [])
      }
      const result = date
        ? await db.execute({
            sql: 'SELECT * FROM nutrition WHERE date = ? ORDER BY date DESC, time DESC',
            args: [date],
          })
        : await db.execute('SELECT * FROM nutrition ORDER BY date DESC, time DESC')
      return res.status(200).json(result.rows || [])
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: 'データの取得に失敗しました' })
    }
  }

  if (req.method === 'POST' || req.method === 'PUT') {
    try {
      const { date, calories, protein, fat, carbs, sugar } = req.body || {}
      if (!date || calories === undefined || calories === null || calories === '') {
        return res.status(400).json({ error: '必須フィールドが不足しています' })
      }
      const time = new Date().toTimeString().slice(0, 8)
      if (req.method === 'PUT') {
        await db.execute({ sql: 'DELETE FROM nutrition WHERE date = ?', args: [date] })
      }
      await db.execute({
        sql: `INSERT INTO nutrition (date, time, meal, calories, protein, fat, carbs, fiber)
              VALUES (?, ?, '食事', ?, ?, ?, ?, ?)`,
        args: [
          date,
          time,
          parseInt(calories, 10) || 0,
          parseFloat(protein) || 0,
          parseFloat(fat) || 0,
          parseFloat(carbs) || 0,
          parseFloat(sugar) || 0,
        ],
      })
      return res.status(200).json({ message: '保存しました' })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: '保存に失敗しました' })
    }
  }

  if (req.method === 'DELETE') {
    try {
      const date = req.query.date || (req.body && req.body.date)
      if (!date) return res.status(400).json({ error: '日付が指定されていません' })
      await db.execute({ sql: 'DELETE FROM nutrition WHERE date = ?', args: [date] })
      return res.status(200).json({ message: '削除しました' })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: '削除に失敗しました' })
    }
  }

  return res.status(405).json({ error: 'Method not allowed' })
}
