// pages/api/food-image.js - 食品画像の配信
// GET ?id=<food_id> → food_images テーブルの data（data URI）を画像として返す
// 一覧APIには画像データを含めず、サムネイルはこのエンドポイント経由で読み込む
import { getDb } from '../../lib/db'
import { requireAuth } from '../../lib/auth'

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return
  if (req.method !== 'GET') return res.status(405).end()
  const id = parseInt(req.query.id, 10)
  if (!id) return res.status(400).end()

  const db = await getDb()
  const result = await db.execute({
    sql: 'SELECT data FROM food_images WHERE food_id = ?',
    args: [id],
  })
  const row = result.rows && result.rows[0]
  if (!row) return res.status(404).end()

  const data = String(row.data || '')
  const m = data.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/)
  if (m) {
    const buf = Buffer.from(m[2], 'base64')
    res.setHeader('Content-Type', m[1])
    res.setHeader('Cache-Control', 'private, max-age=86400')
    return res.status(200).send(buf)
  }
  if (/^https?:\/\//.test(data)) {
    res.writeHead(302, { Location: data })
    return res.end()
  }
  return res.status(404).end()
}
