// pages/api/elecom.js - エレコム体組成計（HCS-BTWLFS01BK）の測定記録
// 業務用InBody（/api/inbody）とは推定式・部位別の定義が違うため別テーブル elecom_data。
// 同じ日に複数回測ることがあるので measured_at（'YYYY-MM-DD HH:mm'）＋ id で持つ。
import { getDb } from '../../lib/db'
import { requireAuth } from '../../lib/auth'

const FIELDS = [
  'weight', 'body_fat_percentage', 'body_fat_mass',
  'skeletal_muscle_mass', 'skeletal_muscle_rate',
  'basal_metabolic_rate', 'visceral_fat_level', 'ffmi', 'bone_mass',
  'subcutaneous_fat_rate', 'bmi',
  'right_arm_muscle', 'left_arm_muscle', 'trunk_muscle',
  'right_leg_muscle', 'left_leg_muscle',
  'right_arm_fat', 'left_arm_fat', 'trunk_fat',
  'right_leg_fat', 'left_leg_fat',
  'impedance0', 'impedance1', 'impedance2', 'impedance3', 'impedance4',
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
      // 全履歴は読まない。直近200件まで（毎朝1件でも半年分以上ある）
      const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 200, 1), 500)
      const result = await db.execute({
        sql: 'SELECT * FROM elecom_data ORDER BY measured_at DESC, id DESC LIMIT ?',
        args: [limit],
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
      const measuredAt = String(b.measured_at || '').trim()
      if (!/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/.test(measuredAt)) {
        return res.status(400).json({ error: '測定日時は YYYY-MM-DD HH:mm 形式で指定してください' })
      }
      const mode = b.mode === 'macho' ? 'macho' : 'normal'
      const cols = ['measured_at', 'mode', ...FIELDS, 'memo']
      const result = await db.execute({
        sql: `INSERT INTO elecom_data (${cols.join(', ')})
              VALUES (${cols.map(() => '?').join(', ')})`,
        args: [measuredAt, mode, ...FIELDS.map((f) => num(b[f])), String(b.memo || '')],
      })
      return res.status(200).json({ message: '保存しました', id: Number(result.lastInsertRowid) })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: '保存に失敗しました' })
    }
  }

  if (req.method === 'DELETE') {
    try {
      const id = parseInt(req.query.id || (req.body && req.body.id), 10)
      if (!id) return res.status(400).json({ error: 'idが指定されていません' })
      await db.execute({ sql: 'DELETE FROM elecom_data WHERE id = ?', args: [id] })
      return res.status(200).json({ message: '削除しました' })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: '削除に失敗しました' })
    }
  }

  return res.status(405).json({ error: 'Method not allowed' })
}
