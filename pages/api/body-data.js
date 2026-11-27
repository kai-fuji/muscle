// pages/api/body-data.js - v1互換（date / weight / body_fat_percentage）
import { getDb } from '../../lib/db'
import { requireAuth } from '../../lib/auth'

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return
  const db = await getDb()

  if (req.method === 'GET') {
    try {
      const result = await db.execute(
        'SELECT date, weight, body_fat as body_fat_percentage FROM body_data ORDER BY date DESC'
      )
      return res.status(200).json(result.rows || [])
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: 'データの取得に失敗しました' })
    }
  }

  if (req.method === 'POST' || req.method === 'PUT') {
    try {
      const { date, weight, body_fat_percentage } = req.body || {}
      if (!date || weight === undefined || weight === null || weight === '') {
        return res.status(400).json({ error: '必須フィールドが不足しています' })
      }
      const weightNum = parseFloat(weight)
      if (Number.isNaN(weightNum)) return res.status(400).json({ error: '体重の値が不正です' })
      const fatNum =
        body_fat_percentage === undefined || body_fat_percentage === null || body_fat_percentage === ''
          ? null
          : parseFloat(body_fat_percentage)
      await db.execute({
        sql: 'INSERT OR REPLACE INTO body_data (date, weight, body_fat) VALUES (?, ?, ?)',
        args: [date, weightNum, fatNum],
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
      await db.execute({ sql: 'DELETE FROM body_data WHERE date = ?', args: [date] })
      return res.status(200).json({ message: '削除しました' })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: '削除に失敗しました' })
    }
  }

  return res.status(405).json({ error: 'Method not allowed' })
}
