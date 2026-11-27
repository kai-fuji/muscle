// pages/api/inbody.js - InBodyデータ（v1の inbody_data テーブル互換）
import { getDb } from '../../lib/db'
import { requireAuth } from '../../lib/auth'

const FIELDS = [
  'weight', 'body_fat_percentage', 'skeletal_muscle_mass', 'muscle_mass', 'body_fat_mass',
  'basal_metabolic_rate', 'inbody_score', 'right_arm_muscle', 'left_arm_muscle', 'trunk_muscle',
  'right_leg_muscle', 'left_leg_muscle', 'right_arm_fat', 'left_arm_fat', 'trunk_fat',
  'right_leg_fat', 'left_leg_fat',
]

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
      const result = await db.execute('SELECT * FROM inbody_data ORDER BY date DESC')
      return res.status(200).json(result.rows || [])
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: 'データの取得に失敗しました' })
    }
  }

  if (req.method === 'POST' || req.method === 'PUT') {
    try {
      const b = req.body || {}
      if (!b.date) return res.status(400).json({ error: '日付は必須です' })
      const cols = ['date', ...FIELDS]
      await db.execute({
        sql: `INSERT OR REPLACE INTO inbody_data (${cols.join(', ')})
              VALUES (${cols.map(() => '?').join(', ')})`,
        args: [b.date, ...FIELDS.map((f) => num(b[f]))],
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
      await db.execute({ sql: 'DELETE FROM inbody_data WHERE date = ?', args: [date] })
      return res.status(200).json({ message: '削除しました' })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: '削除に失敗しました' })
    }
  }

  return res.status(405).json({ error: 'Method not allowed' })
}
