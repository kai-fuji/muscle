// pages/api/export.js - 全データのJSONエクスポート（バックアップ用）
import { getDb } from '../../lib/db'
import { requireAuth } from '../../lib/auth'

const TABLES = ['body_data', 'nutrition', 'training', 'exercises', 'inbody_data', 'foods']

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  const db = await getDb()
  try {
    const out = { exported_at: new Date().toISOString(), version: 2 }
    for (const t of TABLES) {
      const r = await db.execute(`SELECT * FROM ${t}`)
      out[t] = r.rows || []
    }
    return res.status(200).json(out)
  } catch (error) {
    console.error(error)
    return res.status(500).json({ error: 'エクスポートに失敗しました' })
  }
}
