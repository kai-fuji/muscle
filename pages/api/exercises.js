// pages/api/exercises.js - 種目マスター（v1互換 + DELETE追加）
import { getDb } from '../../lib/db'
import { requireAuth } from '../../lib/auth'

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return
  const db = await getDb()

  if (req.method === 'GET') {
    try {
      const result = await db.execute('SELECT name, category FROM exercises ORDER BY category, name')
      return res.status(200).json(result.rows || [])
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: 'データの取得に失敗しました' })
    }
  }

  if (req.method === 'POST') {
    try {
      const { name, category } = req.body || {}
      if (!name || !category) return res.status(400).json({ error: '種目名とカテゴリは必須です' })
      const check = await db.execute({ sql: 'SELECT name FROM exercises WHERE name = ?', args: [name] })
      if (check.rows.length > 0) return res.status(409).json({ error: 'この種目はすでに登録されています' })
      await db.execute({ sql: 'INSERT INTO exercises (name, category) VALUES (?, ?)', args: [name, category] })
      return res.status(200).json({ message: '追加しました' })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: '追加に失敗しました' })
    }
  }

  if (req.method === 'DELETE') {
    try {
      const name = req.query.name || (req.body && req.body.name)
      if (!name) return res.status(400).json({ error: '種目名が指定されていません' })
      await db.execute({ sql: 'DELETE FROM exercises WHERE name = ?', args: [name] })
      return res.status(200).json({ message: '削除しました' })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: '削除に失敗しました' })
    }
  }

  return res.status(405).json({ error: 'Method not allowed' })
}
