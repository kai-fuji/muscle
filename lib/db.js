// lib/db.js - Turso / ローカルSQLite データベース層 (@libsql/client)
// v1（muscle-app）と同じ Turso を共有する。
// 既存5テーブルは v1 と同一スキーマで CREATE TABLE IF NOT EXISTS（既存データに影響なし）。
// v2 の追加は foods テーブルのみ。
import { createClient } from '@libsql/client'
import path from 'path'

let db = null

export async function getDb() {
  if (db) return db

  const tursoUrl = process.env.TURSO_DATABASE_URL
  const tursoToken = process.env.TURSO_AUTH_TOKEN

  if (tursoUrl && tursoToken) {
    db = createClient({ url: tursoUrl, authToken: tursoToken })
  } else {
    const dbPath = path.join(process.cwd(), 'muscle.db')
    db = createClient({ url: `file:${dbPath}` })
  }

  await initializeTables()
  return db
}

async function initializeTables() {
  // コールドスタートのたびに直列で十数回 DB へ往復すると初回表示が遅くなるため、
  // CREATE 系は並列に投げる（IF NOT EXISTS なので競合しても安全）。
  const creates = [
    // ---- v1 と同一スキーマ ----
    `CREATE TABLE IF NOT EXISTS body_data (
      date TEXT PRIMARY KEY,
      weight REAL,
      body_fat REAL
    )`,
    `CREATE TABLE IF NOT EXISTS nutrition (
      date TEXT,
      time TEXT,
      meal TEXT,
      calories REAL,
      protein REAL,
      fat REAL,
      carbs REAL,
      fiber REAL,
      PRIMARY KEY (date, time)
    )`,
    `CREATE TABLE IF NOT EXISTS training (
      date TEXT NOT NULL,
      time TEXT NOT NULL,
      exercise TEXT NOT NULL,
      sets INTEGER,
      reps INTEGER,
      weight REAL,
      negative INTEGER DEFAULT 3,
      interval_seconds INTEGER DEFAULT 60,
      PRIMARY KEY (date, time, exercise)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_training_date ON training(date DESC)`,
    `CREATE TABLE IF NOT EXISTS exercises (
      name TEXT PRIMARY KEY,
      category TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS inbody_data (
      date TEXT PRIMARY KEY,
      weight REAL,
      body_fat_percentage REAL,
      skeletal_muscle_mass REAL,
      muscle_mass REAL,
      body_fat_mass REAL,
      basal_metabolic_rate REAL,
      inbody_score REAL,
      right_arm_muscle REAL,
      left_arm_muscle REAL,
      trunk_muscle REAL,
      right_leg_muscle REAL,
      left_leg_muscle REAL,
      right_arm_fat REAL,
      left_arm_fat REAL,
      trunk_fat REAL,
      right_leg_fat REAL,
      left_leg_fat REAL
    )`,
    // ---- v2 追加: 自分専用 食品マスター ----
    `CREATE TABLE IF NOT EXISTS foods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      jan_code TEXT UNIQUE,
      name TEXT NOT NULL,
      brand TEXT DEFAULT '',
      basis TEXT NOT NULL DEFAULT 'per100g',
      amount_g REAL,
      calories REAL NOT NULL DEFAULT 0,
      protein REAL NOT NULL DEFAULT 0,
      fat REAL NOT NULL DEFAULT 0,
      carbs REAL NOT NULL DEFAULT 0,
      sugar REAL,
      fiber REAL,
      source TEXT NOT NULL DEFAULT 'manual',
      memo TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_foods_name ON foods(name)`,
    // ---- v3 追加: 栄養アイテム（カロミル式の食事明細） ----
    // 1件 = 1食品の実食記録。日次合計は nutrition テーブルへ API 側で同期する。
    `CREATE TABLE IF NOT EXISTS nutrition_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      meal TEXT NOT NULL DEFAULT '朝食',
      food_id INTEGER,
      name TEXT NOT NULL,
      brand TEXT DEFAULT '',
      jan_code TEXT,
      base_label TEXT DEFAULT '',
      base_g REAL,
      grams REAL,
      percent REAL,
      calories REAL NOT NULL DEFAULT 0,
      protein REAL NOT NULL DEFAULT 0,
      fat REAL NOT NULL DEFAULT 0,
      carbs REAL NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_nutrition_items_date ON nutrition_items(date)`,
    // ---- 食品画像の分離（2026-11-28） ----
    // 画像データ（data URI）を行に持つと一覧クエリの応答が極端に遅くなるため、
    // 画像は専用テーブルに分離し、一覧APIは has_image フラグだけ返す。
    // 実画像は /api/food-image?id=<food_id> で配信する。
    // 旧 foods.image_url からの移行は完了済みで、新規登録・更新は直接こちらへ書く。
    `CREATE TABLE IF NOT EXISTS food_images (
      food_id INTEGER PRIMARY KEY,
      data TEXT NOT NULL
    )`,
    // ---- 歩数・活動量（2026-11-29追加） ----
    // Apple Health（ヘルスケア）から Muse 経由で同期する日次歩数。
    // 栄養画面の「歩数連動」目標カロリー計算に使う。
    `CREATE TABLE IF NOT EXISTS daily_steps (
      date TEXT PRIMARY KEY,
      steps INTEGER NOT NULL DEFAULT 0,
      distance_m REAL,
      active_kcal REAL,
      updated_at TEXT DEFAULT (datetime('now'))
    )`,
    // ---- ウエスト（2026-12-02追加） ----
    // 毎朝の腹囲（へそ位）。体重計とInBodyの体脂肪トレンドが食い違うときの
    // 第三の物差しとして、身体データ画面で入力・グラフ表示する。
    `CREATE TABLE IF NOT EXISTS waist_data (
      date TEXT PRIMARY KEY,
      waist_cm REAL NOT NULL,
      updated_at TEXT DEFAULT (datetime('now'))
    )`,
    // ---- エレコム体組成計（2026-12-24追加） ----
    // 家庭用エレコム HCS-BTWLFS01BK の測定記録。業務用InBody（inbody_data）とは
    // 推定式・部位別の定義が違うため別テーブルで管理する。同じ日に複数回測ることが
    // あるので date ではなく measured_at（'YYYY-MM-DD HH:mm'）＋ id で持つ。
    // 体脂肪率は生値を保存し、InBody換算（−4.7ポイント）は表示側の参考値のみ。
    `CREATE TABLE IF NOT EXISTS elecom_data (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      measured_at TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'normal',
      weight REAL,
      body_fat_percentage REAL,
      body_fat_mass REAL,
      skeletal_muscle_mass REAL,
      skeletal_muscle_rate REAL,
      basal_metabolic_rate REAL,
      visceral_fat_level REAL,
      ffmi REAL,
      bone_mass REAL,
      subcutaneous_fat_rate REAL,
      bmi REAL,
      right_arm_muscle REAL,
      left_arm_muscle REAL,
      trunk_muscle REAL,
      right_leg_muscle REAL,
      left_leg_muscle REAL,
      right_arm_fat REAL,
      left_arm_fat REAL,
      trunk_fat REAL,
      right_leg_fat REAL,
      left_leg_fat REAL,
      impedance0 INTEGER,
      impedance1 INTEGER,
      impedance2 INTEGER,
      impedance3 INTEGER,
      impedance4 INTEGER,
      memo TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_elecom_measured_at ON elecom_data(measured_at DESC)`,
  ]
  await Promise.all(creates.map((sql) => db.execute(sql)))
  // ---- 画像URL列（2026-11-28追加、既存テーブルへの列追加） ----
  // 既にあればエラーになるので握りつぶす。
  await Promise.all(
    [
      'ALTER TABLE foods ADD COLUMN image_url TEXT',
      'ALTER TABLE nutrition_items ADD COLUMN image_url TEXT',
      // エレコム生抵抗値5部位（2026-12-26追加、自動同期用。既存レコードはNULL）
      'ALTER TABLE elecom_data ADD COLUMN impedance0 INTEGER',
      'ALTER TABLE elecom_data ADD COLUMN impedance1 INTEGER',
      'ALTER TABLE elecom_data ADD COLUMN impedance2 INTEGER',
      'ALTER TABLE elecom_data ADD COLUMN impedance3 INTEGER',
      'ALTER TABLE elecom_data ADD COLUMN impedance4 INTEGER',
    ].map(
      async (sql) => {
        try {
          await db.execute(sql)
        } catch {}
      }
    )
  )
}
