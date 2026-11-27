// pages/api/import.js - エクスポートJSONの復元（既存と主キーが重なる行は置き換え）
// POST { body_data?: [...], nutrition?: [...], training?: [...], exercises?: [...], inbody_data?: [...], foods?: [...] }
import { getDb } from '../../lib/db'
import { requireAuth } from '../../lib/auth'

async function insertRows(db, table, rows, columns, replace) {
  let count = 0
  for (const row of rows) {
    const values = columns.map((c) => (row[c] === undefined ? null : row[c]))
    await db.execute({
      sql: `INSERT ${replace ? 'OR REPLACE' : 'OR IGNORE'} INTO ${table} (${columns.join(', ')})
            VALUES (${columns.map(() => '?').join(', ')})`,
      args: values,
    })
    count++
  }
  return count
}

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const db = await getDb()
  const b = req.body || {}
  const result = {}
  try {
    if (Array.isArray(b.body_data)) {
      result.body_data = await insertRows(db, 'body_data', b.body_data, ['date', 'weight', 'body_fat'], true)
    }
    if (Array.isArray(b.nutrition)) {
      result.nutrition = await insertRows(
        db, 'nutrition', b.nutrition,
        ['date', 'time', 'meal', 'calories', 'protein', 'fat', 'carbs', 'fiber'], true
      )
    }
    if (Array.isArray(b.training)) {
      result.training = await insertRows(
        db, 'training', b.training,
        ['date', 'time', 'exercise', 'sets', 'reps', 'weight', 'negative', 'interval_seconds'], true
      )
    }
    if (Array.isArray(b.exercises)) {
      result.exercises = await insertRows(db, 'exercises', b.exercises, ['name', 'category'], true)
    }
    if (Array.isArray(b.inbody_data)) {
      result.inbody_data = await insertRows(
        db, 'inbody_data', b.inbody_data,
        ['date', 'weight', 'body_fat_percentage', 'skeletal_muscle_mass', 'muscle_mass', 'body_fat_mass',
         'basal_metabolic_rate', 'inbody_score', 'right_arm_muscle', 'left_arm_muscle', 'trunk_muscle',
         'right_leg_muscle', 'left_leg_muscle', 'right_arm_fat', 'left_arm_fat', 'trunk_fat',
         'right_leg_fat', 'left_leg_fat'], true
      )
    }
    if (Array.isArray(b.foods)) {
      // foods は id を振り直し、JAN重複はスキップ
      const foods = b.foods.map(({ id, ...rest }) => rest)
      result.foods = await insertRows(
        db, 'foods', foods,
        ['jan_code', 'name', 'brand', 'basis', 'amount_g', 'calories', 'protein', 'fat', 'carbs',
         'sugar', 'fiber', 'source', 'memo', 'created_at', 'updated_at'], false
      )
    }
    return res.status(200).json({ ok: true, imported: result })
  } catch (error) {
    console.error(error)
    return res.status(500).json({ error: 'インポートに失敗しました' })
  }
}
