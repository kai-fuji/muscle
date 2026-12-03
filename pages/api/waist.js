// pages/api/waist.js - 日次ウエスト（腹囲・へそ位）
// GET    ?from=YYYY-MM-DD&to=YYYY-MM-DD → [{date, waist_cm}] 古い順
// POST   { date, waist_cm } → upsert
// DELETE ?date=YYYY-MM-DD → 削除
import { getDb } from '../../lib/db'
import { requireAuth } from '../../lib/auth'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function shiftDate(dateStr, delta) {
  const d = new Date(`${dateStr}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + delta)
  return d.toISOString().slice(0, 10)
}

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return
  const db = await getDb()

  if (req.method === 'GET') {
    try {
      const today = new Date().toISOString().slice(0, 10)
      // サーバーはUTCで動くため、JSTの朝は「今日」がまだUTCの昨日になる。
      // デフォルトの to は +1日先にして、当日分が範囲から落ちないようにする
      const to = DATE_RE.test(req.query.to || '') ? req.query.to : shiftDate(today, 1)
      const from = DATE_RE.test(req.query.from || '') ? req.query.from : shiftDate(to, -365)
      const result = await db.execute({
        sql: 'SELECT date, waist_cm FROM waist_data WHERE date >= ? AND date <= ? ORDER BY date ASC',
        args: [from, to],
      })
      return res.status(200).json(result.rows.map((r) => ({ date: r.date, waist_cm: Number(r.waist_cm) })))
    } catch (e) {
      return res.status(500).json({ error: 'ウエストの取得に失敗しました' })
    }
  }

  if (req.method === 'POST') {
    try {
      const { date, waist_cm } = req.body || {}
      if (!DATE_RE.test(date || '')) return res.status(400).json({ error: '日付が不正です' })
      const v = Number(waist_cm)
      if (!Number.isFinite(v) || v < 30 || v > 200) return res.status(400).json({ error: 'ウエストは 30〜200cm で入力してください' })
      await db.execute({
        sql: `INSERT INTO waist_data (date, waist_cm) VALUES (?, ?)
              ON CONFLICT(date) DO UPDATE SET waist_cm = excluded.waist_cm, updated_at = datetime('now')`,
        args: [date, v],
      })
      return res.status(200).json({ ok: true })
    } catch (e) {
      return res.status(500).json({ error: 'ウエストの保存に失敗しました' })
    }
  }

  if (req.method === 'DELETE') {
    try {
      const date = req.query.date || ''
      if (!DATE_RE.test(date)) return res.status(400).json({ error: '日付が不正です' })
      await db.execute({ sql: 'DELETE FROM waist_data WHERE date = ?', args: [date] })
      return res.status(200).json({ ok: true })
    } catch (e) {
      return res.status(500).json({ error: 'ウエストの削除に失敗しました' })
    }
  }

  return res.status(405).json({ error: 'Method not allowed' })
}
