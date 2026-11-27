// pages/api/training.js - トレーニング記録（v1のAPI仕様に合わせた実装）
// 実テーブルは 1セット=1行（date, time="HH:mm:ss.<セット順>", exercise, sets=セット番号, reps, weight, negative, interval_seconds）
// GET: 行を 日付+時刻+種目 でグループ化して返す {date, datetime, exercise, sets:[{weight,reps,negative}], interval_seconds}
//      ?year=&month= で月指定も可（v1互換）
// POST: {date, datetime, exercise, sets:[...], interval_seconds} を行に展開して保存
// PUT:  {old_datetime, ...} 旧セッションを削除してから再登録（編集）
// DELETE: ?datetime=YYYY-MM-DDTHH:mm:ss で該当セッションを削除
import { getDb } from '../../lib/db'
import { requireAuth } from '../../lib/auth'

function groupRows(rows) {
  const grouped = {}
  for (const row of rows) {
    const baseTime = String(row.time || '00:00:00').split('.')[0]
    const key = `${row.date}_${baseTime}_${row.exercise}`
    if (!grouped[key]) {
      grouped[key] = {
        date: row.date,
        datetime: `${row.date}T${baseTime}`,
        exercise: row.exercise,
        sets: [],
        interval_seconds: row.interval_seconds ?? 60,
        negative: row.negative ?? 3,
      }
    }
    grouped[key].sets.push({
      weight: row.weight || 0,
      reps: row.reps || 0,
      negative: row.negative ?? 3,
    })
  }
  return Object.values(grouped).sort((a, b) => (a.datetime < b.datetime ? 1 : -1))
}

// 全件取得は月ごとに区切って読む（実績のある高速な読み方に統一する。
// テーブル全体を一括で読むと応答が返らない事象が本番で確認されたため）
async function fetchAllRowsByMonth(db) {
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
  return rows
}

async function insertSession(db, { date, datetime, exercise, sets, interval_seconds }) {
  const timePart = datetime && String(datetime).includes('T')
    ? String(datetime).slice(11, 19)
    : new Date().toTimeString().slice(0, 8)
  const intervalValue = interval_seconds !== undefined && interval_seconds !== null && interval_seconds !== ''
    ? parseInt(interval_seconds, 10)
    : 60
  for (let i = 0; i < sets.length; i++) {
    const set = sets[i]
    const reps = parseInt(set.reps || 0, 10)
    const weight = parseFloat(set.weight || 0)
    const negative = parseInt(set.negative, 10) || 3
    if (Number.isNaN(reps) || Number.isNaN(weight)) continue
    await db.execute({
      sql: `INSERT OR REPLACE INTO training
        (date, time, exercise, sets, reps, weight, negative, interval_seconds)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [date, `${timePart}.${i}`, exercise, i + 1, reps, weight, negative, intervalValue],
    })
  }
}

async function deleteSession(db, datetime, exercise) {
  const [date, time] = String(datetime).split('T')
  if (!date || !time) return
  if (exercise) {
    await db.execute({
      sql: 'DELETE FROM training WHERE date = ? AND time LIKE ? AND exercise = ?',
      args: [date, `${time}%`, exercise],
    })
  } else {
    await db.execute({
      sql: 'DELETE FROM training WHERE date = ? AND time LIKE ?',
      args: [date, `${time}%`],
    })
  }
}

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return
  const db = await getDb()

  if (req.method === 'GET') {
    try {
      const { year, month } = req.query
      let result
      if (year && month) {
        const start = `${year}-${String(month).padStart(2, '0')}-01`
        let ny = parseInt(year, 10)
        let nm = parseInt(month, 10) + 1
        if (nm > 12) { nm = 1; ny += 1 }
        const end = `${ny}-${String(nm).padStart(2, '0')}-01`
        result = await db.execute({
          sql: 'SELECT * FROM training WHERE date >= ? AND date < ? ORDER BY date ASC, time ASC',
          args: [start, end],
        })
      } else {
        return res.status(200).json(groupRows(await fetchAllRowsByMonth(db)))
      }
      return res.status(200).json(groupRows(result.rows || []))
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: 'データの取得に失敗しました' })
    }
  }

  if (req.method === 'POST') {
    try {
      const b = req.body || {}
      if (!b.date || !b.exercise || !Array.isArray(b.sets) || b.sets.length === 0) {
        return res.status(400).json({ error: '日付・種目・セットが必要です' })
      }
      await insertSession(db, b)
      return res.status(200).json({ message: '保存しました' })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: '保存に失敗しました' })
    }
  }

  if (req.method === 'PUT') {
    try {
      const b = req.body || {}
      if (!b.date || !b.exercise || !Array.isArray(b.sets) || b.sets.length === 0) {
        return res.status(400).json({ error: '日付・種目・セットが必要です' })
      }
      if (b.old_datetime) await deleteSession(db, b.old_datetime, b.exercise)
      await insertSession(db, b)
      return res.status(200).json({ message: '更新しました' })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: '更新に失敗しました' })
    }
  }

  if (req.method === 'DELETE') {
    try {
      const datetime = req.query.datetime || (req.body && req.body.datetime)
      const exercise = req.query.exercise || (req.body && req.body.exercise)
      if (!datetime) return res.status(400).json({ error: '日時が指定されていません' })
      await deleteSession(db, datetime, exercise)
      return res.status(200).json({ message: '削除しました' })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: '削除に失敗しました' })
    }
  }

  return res.status(405).json({ error: 'Method not allowed' })
}
