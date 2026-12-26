// lib/elecom-sync-run.js - エレコムクラウド差分同期の本体
// /api/elecom-sync（cron）と、朝食記録時の自動トリガーの両方から使う。
// cloud user ID は環境変数 ELECOM_CLOUD_USER_ID（Vercel に直接登録。
// チャット・GitHub・ログ・レスポンスには出さない）。
import { elecomProfile, estimateElecom, fetchLimbRecords, formatJst, parseJst } from './elecom'

const VALUE_FIELDS = [
  'weight', 'body_fat_percentage', 'body_fat_mass',
  'skeletal_muscle_mass', 'skeletal_muscle_rate',
  'basal_metabolic_rate', 'visceral_fat_level', 'ffmi', 'bone_mass',
  'subcutaneous_fat_rate', 'bmi',
  'right_arm_muscle', 'left_arm_muscle', 'trunk_muscle',
  'right_leg_muscle', 'left_leg_muscle',
  'right_arm_fat', 'left_arm_fat', 'trunk_fat',
  'right_leg_fat', 'left_leg_fat',
]

export async function runElecomSync(db) {
  const cloudUserId = process.env.ELECOM_CLOUD_USER_ID
  if (!cloudUserId) {
    const err = new Error('elecom env missing')
    err.code = 'ENV_MISSING'
    throw err
  }
  const latest = await db.execute(
    'SELECT measured_at FROM elecom_data ORDER BY measured_at DESC, id DESC LIMIT 1'
  )
  const latestAt = latest.rows && latest.rows[0] ? latest.rows[0].measured_at : null
  const latestUnix = latestAt ? parseJst(latestAt) : null
  // 差分取得。取りこぼし防止に最新測定から1時間重ね、初回は過去30日分。
  const updateTime =
    latestUnix !== null
      ? latestUnix - 3600
      : Math.floor(Date.now() / 1000) - 30 * 86400

  const records = await fetchLimbRecords(cloudUserId, updateTime)
  const profile = elecomProfile()

  // 既存の測定時刻（手入力含む）は上書きしない
  const existing = await db.execute('SELECT measured_at FROM elecom_data')
  const existingSet = new Set((existing.rows || []).map((r) => r.measured_at))

  let inserted = 0
  let latestFetchedAt = null
  const cols = [
    'measured_at', 'mode', ...VALUE_FIELDS,
    'impedance0', 'impedance1', 'impedance2', 'impedance3', 'impedance4', 'memo',
  ]
  const insertSql = `INSERT INTO elecom_data (${cols.join(', ')})
                     VALUES (${cols.map(() => '?').join(', ')})`

  const sorted = [...records].sort((a, b) => (a.log_date || 0) - (b.log_date || 0))
  for (const rec of sorted) {
    const logDate = Number(rec.log_date)
    if (!logDate) continue
    const measuredAt = formatJst(logDate)
    if (!latestFetchedAt || measuredAt > latestFetchedAt) latestFetchedAt = measuredAt
    if (existingSet.has(measuredAt)) continue

    const impedance = [0, 1, 2, 3, 4].map((i) => {
      const v = Number(rec[`impedance${i}`])
      return Number.isFinite(v) ? Math.round(v) : null
    })
    const weight = Number(rec.weight)
    const healthmode = Number(rec.healthmode || 0)
    const isNormal = healthmode === 0
    // 通常モードのみ表示値を計算。通常以外は生データ（体重・抵抗値）のみ保存。
    const values =
      isNormal && Number.isFinite(weight) && impedance.every((v) => v !== null)
        ? estimateElecom(profile, weight, impedance)
        : { weight: Number.isFinite(weight) ? weight : null }

    await db.execute({
      sql: insertSql,
      args: [
        measuredAt,
        isNormal ? 'normal' : 'macho',
        ...VALUE_FIELDS.map((f) => (values[f] === undefined ? null : values[f])),
        ...impedance,
        `自動同期 healthmode=${healthmode}`,
      ],
    })
    existingSet.add(measuredAt)
    inserted += 1

    // 朝測定（12時前）は身体タブの日次系列にも反映する。
    // 夜測定で朝の代表値を上書きしないための条件。
    const hour = Number(measuredAt.slice(11, 13))
    if (hour < 12 && values.weight != null && values.body_fat_percentage != null) {
      await db.execute({
        sql: 'INSERT OR REPLACE INTO body_data (date, weight, body_fat) VALUES (?, ?, ?)',
        args: [measuredAt.slice(0, 10), values.weight, values.body_fat_percentage],
      })
    }
  }

  return {
    fetched: records.length,
    inserted,
    latest_measured_at: latestFetchedAt || latestAt,
  }
}
