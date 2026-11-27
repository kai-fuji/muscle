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
      if (t === 'training') {
        // training は一括読みで応答が返らない事象があるため月ごとに区切って読む
        const ranges = []
        const now = new Date()
        let y = 2025
        let m = 1
        while (y < now.getFullYear() || (y === now.getFullYear() && m <= now.getMonth() + 2)) {
          const start = `${y}-${String(m).padStart(2, '0')}-01`
          let ny = y
          let nm = m + 1
          if (nm > 12) { nm = 1; ny += 1 }
          ranges.push([start, `${ny}-${String(nm).padStart(2, '0')}-01`])
          m += 1
          if (m > 12) { m = 1; y += 1 }
        }
        const results = await Promise.all(
          ranges.map(([start, end]) =>
            db.execute({
              sql: 'SELECT * FROM training WHERE date >= ? AND date < ? ORDER BY date ASC, time ASC',
              args: [start, end],
            })
          )
        )
        const rows = []
        for (const r of results) rows.push(...(r.rows || []))
        out[t] = rows
        continue
      }
      const r = await db.execute(`SELECT * FROM ${t}`)
      out[t] = r.rows || []
    }
    return res.status(200).json(out)
  } catch (error) {
    console.error(error)
    return res.status(500).json({ error: 'エクスポートに失敗しました' })
  }
}
