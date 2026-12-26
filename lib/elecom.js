// lib/elecom.js - エレコムクラウド自動取得 + 部位別推定式
// 認証式・推定式は ELECOM Healthcare Android 1.3.1 の静的解析で確定したもの
// （2026-12-26、実測ペアで全表示値一致を確認済み）。
//
// 認証: param={"user_id":"<平文の数字>","update_time":"<unix秒>"}（項目順は実通信で確認）
//       hash=MD5(param)hex、key={"hash":Base64(AES-256-ECB-PKCS7(hash, 鍵=hash))}
//       セッション・Cookie・端末バインドなし。必要な秘密は cloud user ID のみ。
// 推定: 部位別・全身とも線形回帰 a*H^2/R + b*W + c*age + d*sex + const。
//       impedance0=右腕 1=左腕 2=体幹 3=右脚 4=左脚、Ω = raw * 0.1。
//       通常モード（クラウド healthmode=0）は抵抗生値・全身 factor 0.92 で一致。
//       マッチョ等のモード分岐は未確定のため、通常以外は表示値を計算しない。
import crypto from 'crypto'

const ENDPOINT = 'https://hello.elecom.co.jp/healthcareLimbDevice/limbdevicelogdownload/'

// プロフィール。環境変数で上書き可。
// 注意: 年齢は誕生日で変わる。ELECOM_AGE を更新しないと推定値が少しずれる。
export function elecomProfile() {
  return {
    heightCm: parseFloat(process.env.ELECOM_HEIGHT_CM) || 173.0,
    age: parseInt(process.env.ELECOM_AGE, 10) || 30,
    sex: process.env.ELECOM_SEX === 'female' ? 'female' : 'male',
  }
}

// ---- 認証 ----

function escapeValue(value) {
  // アプリ内 _mapToString の値エスケープ（順序もアプリ通り）
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\//g, '\\/')
    .replace(/\x08/g, '\\b')
    .replace(/\f/g, '\\f')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
}

function mapToString(mapping) {
  const parts = Object.entries(mapping).map(
    ([k, v]) => `"${k}":"${escapeValue(v)}"`
  )
  return `{${parts.join(',')}}`
}

export function buildElecomRequestBody(cloudUserId, updateTime, variant) {
  const paramStr = mapToString({
    user_id: String(cloudUserId),
    update_time: String(updateTime),
  })
  const hash = crypto.createHash('md5').update(paramStr, 'utf8').digest('hex')
  const hashBuf = Buffer.from(hash, 'ascii')
  let token
  if (variant === 'ctr-iv' || variant === 'cfb-iv' || variant === 'ofb-iv') {
    // 診断用: IV(ゼロ16バイト) + ストリーム暗号文(32バイト) = 48バイト
    const mode = variant.split('-')[0]
    const iv = Buffer.alloc(16)
    const cipher = crypto.createCipheriv(`aes-256-${mode}`, hashBuf, iv)
    const encrypted = Buffer.concat([cipher.update(hashBuf), cipher.final()])
    token = Buffer.concat([iv, encrypted]).toString('base64')
  } else if (variant === 'ctr-padded') {
    const cipher = crypto.createCipheriv('aes-256-ctr', hashBuf, Buffer.alloc(16))
    const padded = Buffer.concat([hashBuf, Buffer.alloc(16, 16)])
    token = Buffer.concat([cipher.update(padded), cipher.final()]).toString('base64')
  } else if (variant === 'cbc-iv0') {
    const cipher = crypto.createCipheriv('aes-256-cbc', hashBuf, Buffer.alloc(16))
    token = Buffer.concat([cipher.update(hashBuf), cipher.final()]).toString('base64')
  } else {
    const cipher = crypto.createCipheriv('aes-256-ecb', hashBuf, null)
    token = Buffer.concat([cipher.update(hashBuf), cipher.final()]).toString('base64')
  }
  const keyStr = mapToString({ hash: token })
  return new URLSearchParams({ param: paramStr, key: keyStr }).toString()
}

export async function fetchLimbRecords(cloudUserId, updateTime, variant) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30000)
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
        'User-Agent': 'Dart/3.8 (dart:io)',
        'Accept-Encoding': 'gzip',
      },
      body: buildElecomRequestBody(cloudUserId, updateTime, variant),
      // リダイレクトは追わない（想定外の送信先へ認証値を送らないため）
      redirect: 'manual',
      signal: controller.signal,
    })
    if (res.status >= 300 && res.status < 400) {
      throw new Error('elecom api redirect')
    }
    if (!res.ok) throw new Error(`elecom api http ${res.status}`)
    const payload = await res.json()
    const errcode = payload && payload.state ? payload.state.errcode : undefined
    if (errcode === 901) return [] // 新規なし
    if (errcode !== 0) {
      // errtxt は診断用。数字列（ID等が混ざる可能性）は伏せて短く切る。
      const errtxt = String((payload.state && payload.state.errtxt) || '')
        .replace(/\d+/g, '#')
        .slice(0, 80)
      throw new Error(`elecom api error errcode=${errcode} errtxt=${errtxt}`)
    }
    return Array.isArray(payload.content) ? payload.content : []
  } finally {
    clearTimeout(timer)
  }
}

// ---- 推定式 ----

const ORDER = ['right_arm', 'left_arm', 'trunk', 'right_leg', 'left_leg']
// (a*H^2/R, b*W, c*age, d*sex, const)  sex: 男性0 / 女性1
const MUSCLE = {
  right_arm: [0.0209633, 0.0135536, -0.0039082, -0.28577, -0.1156189],
  left_arm: [0.0226038, 0.0123571, -0.0034447, -0.2070111, -0.3545046],
  trunk: [0.0011212, 0.0429577, -0.0281346, -0.6863399, 0.6120192],
  right_leg: [0.036296, 0.058445, -0.020434, -0.813904, 0.941394],
  left_leg: [0.037534, 0.057698, -0.020938, -0.771812, 0.669726],
}
const FAT = {
  right_arm: [-0.0122464, 0.038169, 0.0026779, 0.241668, -0.6137584],
  left_arm: [-0.0147065, 0.0393297, 0.0030368, 0.1890228, -0.5189139],
  trunk: [-0.008618, 0.344437, 0.054948, 2.800423, -9.956628],
  right_leg: [-0.014909, 0.07291, 0.0, 1.361637, -0.618869],
  left_leg: [-0.015602, 0.074338, 0.0, 1.338754, -0.627222],
}

function roundTo(x, digits) {
  if (!Number.isFinite(x)) return 0
  const p = 10 ** digits
  return x >= 0 ? Math.floor(x * p + 0.5) / p : -Math.floor(-x * p + 0.5) / p
}

// 通常モードの表示値を計算する。impedance は raw 値5部位の配列。
export function estimateElecom(profile, weightKg, impedance) {
  const { heightCm: H, age } = profile
  const s = profile.sex === 'female' ? 1 : 0
  const W = weightKg
  const R = {}
  ORDER.forEach((p, i) => {
    R[p] = impedance[i] * 0.1
  })
  // 全身抵抗（体幹を2回数える＝左右経路の平均、通常モード factor 0.92）
  const rWhole = (0.92 * (ORDER.reduce((sum, p) => sum + R[p], 0) + R.trunk)) / 2

  const lin = (coef, r) => {
    const [a, b, c, d, k] = coef
    return (a * H * H) / r + b * W + c * age + d * s + k
  }
  const muscle = {}
  const fat = {}
  for (const p of ORDER) {
    muscle[p] = lin(MUSCLE[p], R[p])
    fat[p] = lin(FAT[p], R[p])
  }
  const smWhole =
    (0.333884 * H * H) / rWhole + 0.159203 * W - 0.077701 * age - 1.838965 * s + 0.522896
  const bfFactor = s === 1 ? 20.5 / ((W / H / H) * 10000) : 1.0
  const bfWhole =
    (-0.519071 * H * H) / rWhole + 0.664898 * W + 0.073499 * age + 2.990284 * s - 5.701029 * bfFactor
  const bone = (0.01 * H * H) / rWhole + 0.01 * W - 0.011 * age - 0.215 * s + 1.549
  const visceralVol =
    (-2.6337 * H * H) / R.trunk + 91.4962 * W + 32.6337 * age - 220.9513 * s - 2813.6156
  const bmr = (0.048 * W + 0.0234 * H - 0.0138 * age - 0.5473 * s - 0.4235) * 1000 / 4.186

  return {
    weight: W,
    body_fat_percentage: roundTo((bfWhole / W) * 100, 1),
    body_fat_mass: roundTo(bfWhole, 2),
    skeletal_muscle_mass: roundTo(smWhole, 2),
    skeletal_muscle_rate: roundTo((smWhole / W) * 100, 1),
    basal_metabolic_rate: Math.round(bmr),
    // 内臓脂肪レベルへの変換閾値は未抽出のため null（量のみ計算可能だが保存先なし）
    visceral_fat_level: null,
    ffmi: roundTo(((W - bfWhole) / H / H) * 10000, 1),
    bone_mass: roundTo(bone, 1),
    subcutaneous_fat_rate: roundTo(((bfWhole - (visceralVol * 0.9) / 1000) / W) * 100, 1),
    bmi: roundTo((W / H / H) * 10000, 1),
    right_arm_muscle: roundTo(muscle.right_arm, 1),
    left_arm_muscle: roundTo(muscle.left_arm, 1),
    trunk_muscle: roundTo(muscle.trunk, 1),
    right_leg_muscle: roundTo(muscle.right_leg, 1),
    left_leg_muscle: roundTo(muscle.left_leg, 1),
    right_arm_fat: roundTo(fat.right_arm, 1),
    left_arm_fat: roundTo(fat.left_arm, 1),
    trunk_fat: roundTo(fat.trunk, 1),
    right_leg_fat: roundTo(fat.right_leg, 1),
    left_leg_fat: roundTo(fat.left_leg, 1),
  }
}

// unix秒 → 'YYYY-MM-DD HH:mm'（JST）
export function formatJst(unixSeconds) {
  const d = new Date((unixSeconds + 9 * 3600) * 1000)
  const pad = (n) => String(n).padStart(2, '0')
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
  )
}

// 'YYYY-MM-DD HH:mm'（JST）→ unix秒
export function parseJst(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?$/.exec(String(text || ''))
  if (!m) return null
  const [, y, mo, da, h = '0', mi = '0'] = m
  return Date.UTC(+y, +mo - 1, +da, +h, +mi) / 1000 - 9 * 3600
}
