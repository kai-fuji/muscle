// pages/api/elecom-sync.js - エレコムクラウドから部位別測定を自動取得して登録
// Muse の cron が毎日1回叩く想定。既存APIと同じ Bearer 認証必須。
// cloud user ID は環境変数 ELECOM_CLOUD_USER_ID（Vercel に直接登録。
// チャット・GitHub・ログ・レスポンスには出さない）。
import crypto from 'crypto'
import { getDb } from '../../lib/db'
import { requireAuth } from '../../lib/auth'
import { buildElecomRequestBody, elecomProfile, estimateElecom, fetchLimbRecords, formatJst, parseJst } from '../../lib/elecom'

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

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return
  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }
  const cloudUserId = process.env.ELECOM_CLOUD_USER_ID
  if (!cloudUserId) {
    return res.status(500).json({ error: 'ELECOM_CLOUD_USER_ID が未設定です' })
  }

  // 診断用: 指定 update_time で組み立てたリクエストの長さだけ返す（値そのものは出さない）
  if (req.body && req.body.mode === 'diag') {
    const ut = Number(req.body.update_time) || 0
    const body = buildElecomRequestBody(cloudUserId, ut)
    const fields = new URLSearchParams(body)
    const paramRaw = fields.get('param') || ''
    const keyRaw = fields.get('key') || ''
    let token = ''
    try { token = JSON.parse(keyRaw).hash || '' } catch (e) {}
    return res.status(200).json({
      param_length: paramRaw.length,
      key_length: keyRaw.length,
      token_length: token.length,
      backslash_slash_count: (keyRaw.match(/\\\//g) || []).length,
      body_length: body.length,
    })
  }

  // 診断用2: 署名式バリエーションの token 内 / と + の個数だけ返す
  if (req.body && req.body.mode === 'diag2') {
    const ut = String(Number(req.body.update_time) || 0)
    const uid = String(cloudUserId)
    const paramA = `{"user_id":"${uid}","update_time":"${ut}"}`
    const paramB = `{"update_time":"${ut}","user_id":"${uid}"}`
    const md5hex = (s) => crypto.createHash('md5').update(s, 'utf8').digest('hex')
    const sha256hex = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex')
    const aesEcb = (plain, key) => {
      const c = crypto.createCipheriv('aes-256-ecb', Buffer.from(key, 'ascii'), null)
      return Buffer.concat([c.update(Buffer.from(plain, 'ascii')), c.final()]).toString('base64')
    }
    const aesCbcZeroIv = (plain, key) => {
      const c = crypto.createCipheriv('aes-256-cbc', Buffer.from(key, 'ascii'), Buffer.alloc(16))
      return Buffer.concat([c.update(Buffer.from(plain, 'ascii')), c.final()]).toString('base64')
    }
    const variants = {}
    const add = (name, token) => {
      variants[name] = {
        length: token.length,
        slash: (token.match(/\//g) || []).length,
        plus: (token.match(/\+/g) || []).length,
      }
    }
    for (const [label, param] of [['A', paramA], ['B', paramB]]) {
      const h = md5hex(param)
      add(`${label}_md5_ecb`, aesEcb(h, h))
      add(`${label}_md5_cbc0`, aesCbcZeroIv(h, h))
      add(`${label}_md5upper_ecb`, aesEcb(h.toUpperCase(), h.toUpperCase()))
      const s = sha256hex(param).slice(0, 32)
      add(`${label}_sha256_ecb`, aesEcb(s, s))
      add(`${label}_md5_ecb_plainparam_keyhash`, aesEcb(param.slice(0, 32), h))
    }
    const hUid = md5hex(uid)
    add('uidonly_md5_ecb', aesEcb(hUid, hUid))
    return res.status(200).json({ variants })
  }

  // 診断用3: 署名式バリエーションを広く試し、token内の / と + の位置だけ返す
  if (req.body && req.body.mode === 'diag3') {
    const ut = String(Number(req.body.update_time) || 0)
    const uid = String(cloudUserId)
    const paramA = `{"user_id":"${uid}","update_time":"${ut}"}`
    const paramB = `{"update_time":"${ut}","user_id":"${uid}"}`
    const md5hex = (s) => crypto.createHash('md5').update(s, 'utf8').digest('hex')
    const sha256hex = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex')
    const enc = (algo, key, iv, plain) => {
      const c = crypto.createCipheriv(algo, key, iv)
      return Buffer.concat([c.update(plain), c.final()]).toString('base64')
    }
    const out = {}
    const add = (name, token) => {
      out[name] = {
        length: token.length,
        slash: [...token].flatMap((c, i) => (c === '/' ? [i] : [])),
        plus: [...token].flatMap((c, i) => (c === '+' ? [i] : [])),
      }
    }
    const inputs = {
      paramA,
      paramB,
      dartMap: `{user_id: ${uid}, update_time: ${ut}}`,
      uidUt: uid + ut,
      utUid: ut + uid,
      uidOnly: uid,
      utOnly: ut,
      paramA_saltSuffix: paramA + 'elecom-7Dnmej5bcBBsaiuvvd',
      paramA_saltPrefix: 'elecom-7Dnmej5bcBBsaiuvvd' + paramA,
    }
    for (const [label, input] of Object.entries(inputs)) {
      const h = md5hex(input)
      const hBuf = Buffer.from(h, 'ascii')
      add(`${label}_md5_ecb256`, enc('aes-256-ecb', hBuf, null, hBuf))
      add(`${label}_md5_cbc256_iv0`, enc('aes-256-cbc', hBuf, Buffer.alloc(16), hBuf))
      add(`${label}_md5_cbc256_ivhash16`, enc('aes-256-cbc', hBuf, hBuf.subarray(0, 16), hBuf))
      add(`${label}_md5_ecb128_key16`, enc('aes-128-ecb', hBuf.subarray(0, 16), null, hBuf))
      add(`${label}_md5_ecb128_keyraw`, enc('aes-128-ecb', Buffer.from(h, 'hex'), null, hBuf))
      const s = sha256hex(input)
      add(`${label}_sha256_ecb256`, enc('aes-256-ecb', Buffer.from(s.slice(0, 32), 'ascii'), null, Buffer.from(s.slice(0, 32), 'ascii')))
      add(`${label}_md5_ecb256_plaininput32`, enc('aes-256-ecb', hBuf, null, Buffer.from(input.slice(0, 32).padEnd(32, ' '), 'ascii')))
    }
    return res.status(200).json({ variants: out })
  }

  // 診断用4: 入力文字列とハッシュ変換の組み合わせを広く試す
  if (req.body && req.body.mode === 'diag4') {
    const ut = String(Number(req.body.update_time) || 0)
    const uid = String(cloudUserId)
    const paramA = `{"user_id":"${uid}","update_time":"${ut}"}`
    const md5hex = (s) => crypto.createHash('md5').update(s, 'utf8').digest('hex')
    const sha1hex = (s) => crypto.createHash('sha1').update(s, 'utf8').digest('hex')
    const sha256hex = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex')
    const enc = (algo, key, iv, plain) => {
      const c = crypto.createCipheriv(algo, key, iv)
      return Buffer.concat([c.update(plain), c.final()]).toString('base64')
    }
    const out = {}
    const add = (name, token) => {
      out[name] = {
        length: token.length,
        slash: [...token].flatMap((c, i) => (c === '/' ? [i] : [])),
        plus: [...token].flatMap((c, i) => (c === '+' ? [i] : [])),
      }
    }
    const inputs = {
      paramA,
      paramASpaces: `{ "user_id": "${uid}", "update_time": "${ut}" }`,
      paramAColonSpace: `{"user_id": "${uid}", "update_time": "${ut}"}`,
      form: `user_id=${uid}&update_time=${ut}`,
      formRev: `update_time=${ut}&user_id=${uid}`,
      dartMap: `{user_id: ${uid}, update_time: ${ut}}`,
      uidUt: uid + ut,
      utUid: ut + uid,
      uidSlashUt: `${uid}/${ut}`,
      paramAEncoded: encodeURIComponent(paramA),
    }
    for (const [label, input] of Object.entries(inputs)) {
      const hashes = {
        md5: md5hex(input),
        md5md5: md5hex(md5hex(input)),
        sha1_32: sha1hex(input).slice(0, 32),
        sha256_32: sha256hex(input).slice(0, 32),
        sha256_last32: sha256hex(input).slice(32),
      }
      for (const [hlabel, h] of Object.entries(hashes)) {
        const hBuf = Buffer.from(h, 'ascii')
        add(`${label}_${hlabel}_ecb256`, enc('aes-256-ecb', hBuf, null, hBuf))
        add(`${label}_${hlabel}_cbc256_iv0`, enc('aes-256-cbc', hBuf, Buffer.alloc(16), hBuf))
        add(`${label}_${hlabel}_cbc256_ivh16`, enc('aes-256-cbc', hBuf, hBuf.subarray(0, 16), hBuf))
        add(`${label}_${hlabel}_ecb256_revplain`, enc('aes-256-ecb', hBuf, null, Buffer.from([...h].reverse().join(''), 'ascii')))
      }
    }
    // key/plain が別ハッシュの組み合わせ
    const hParam = md5hex(paramA)
    const hUid = md5hex(uid)
    const hUt = md5hex(ut)
    add('keyParam_plainUid', enc('aes-256-ecb', Buffer.from(hParam, 'ascii'), null, Buffer.from(hUid, 'ascii')))
    add('keyUid_plainParam', enc('aes-256-ecb', Buffer.from(hUid, 'ascii'), null, Buffer.from(hParam, 'ascii')))
    add('keyParam_plainUt', enc('aes-256-ecb', Buffer.from(hParam, 'ascii'), null, Buffer.from(hUt, 'ascii')))
    return res.status(200).json({ variants: out })
  }

  // 診断用5: ストリーム系モード（SIC/CTR/CFB/OFB）とIVの組み合わせ
  if (req.body && req.body.mode === 'diag5') {
    const ut = String(Number(req.body.update_time) || 0)
    const uid = String(cloudUserId)
    const paramA = `{"user_id":"${uid}","update_time":"${ut}"}`
    const paramB = `{"update_time":"${ut}","user_id":"${uid}"}`
    const md5hex = (s) => crypto.createHash('md5').update(s, 'utf8').digest('hex')
    const enc = (algo, key, iv, plain) => {
      const c = crypto.createCipheriv(algo, key, iv)
      return Buffer.concat([c.update(plain), c.final()]).toString('base64')
    }
    const out = {}
    const add = (name, token) => {
      out[name] = {
        length: token.length,
        slash: [...token].flatMap((c, i) => (c === '/' ? [i] : [])),
        plus: [...token].flatMap((c, i) => (c === '+' ? [i] : [])),
      }
    }
    const inputs = { paramA, paramB, uidUt: uid + ut, utUid: ut + uid, uidOnly: uid }
    for (const [label, input] of Object.entries(inputs)) {
      const h = md5hex(input)
      const hBuf = Buffer.from(h, 'ascii')
      const padded = Buffer.concat([hBuf, Buffer.alloc(16, 16)])
      const ivs = {
        iv0: Buffer.alloc(16),
        ivh16: hBuf.subarray(0, 16),
        ivmd5raw: Buffer.from(h, 'hex'),
      }
      for (const [ivLabel, iv] of Object.entries(ivs)) {
        for (const mode of ['ctr', 'cfb', 'ofb', 'cbc']) {
          add(`${label}_${mode}_${ivLabel}`, enc(`aes-256-${mode}`, hBuf, iv, padded))
        }
      }
    }
    return res.status(200).json({ variants: out })
  }

  // 診断用6: CFB-64 / OFB-64（64ビットセグメント方式）
  if (req.body && req.body.mode === 'diag6') {
    const ut = String(Number(req.body.update_time) || 0)
    const uid = String(cloudUserId)
    const paramA = `{"user_id":"${uid}","update_time":"${ut}"}`
    const paramB = `{"update_time":"${ut}","user_id":"${uid}"}`
    const md5hex = (s) => crypto.createHash('md5').update(s, 'utf8').digest('hex')
    const aesBlock = (key, block) => {
      const c = crypto.createCipheriv('aes-256-ecb', key, null)
      c.setAutoPadding(false)
      return Buffer.concat([c.update(block), c.final()])
    }
    const segmentMode = (key, iv, plain, feedback) => {
      let register = Buffer.from(iv)
      const out = Buffer.alloc(plain.length)
      for (let offset = 0; offset < plain.length; offset += 8) {
        const keystream = aesBlock(key, register)
        const segment = plain.subarray(offset, offset + 8)
        const cipherSegment = Buffer.alloc(segment.length)
        for (let i = 0; i < segment.length; i++) {
          cipherSegment[i] = segment[i] ^ keystream[i]
        }
        cipherSegment.copy(out, offset)
        const feed = feedback === 'cipher' ? cipherSegment : keystream.subarray(0, 8)
        register = Buffer.concat([register.subarray(8), feed])
      }
      return out.toString('base64')
    }
    const out = {}
    const add = (name, token) => {
      out[name] = {
        length: token.length,
        slash: [...token].flatMap((c, i) => (c === '/' ? [i] : [])),
        plus: [...token].flatMap((c, i) => (c === '+' ? [i] : [])),
      }
    }
    const inputs = { paramA, paramB, uidUt: uid + ut, uidOnly: uid }
    for (const [label, input] of Object.entries(inputs)) {
      const h = md5hex(input)
      const hBuf = Buffer.from(h, 'ascii')
      const padded = Buffer.concat([hBuf, Buffer.alloc(16, 16)])
      const ivs = {
        iv0: Buffer.alloc(16),
        ivh16: hBuf.subarray(0, 16),
        ivmd5raw: Buffer.from(h, 'hex'),
      }
      for (const [ivLabel, iv] of Object.entries(ivs)) {
        add(`${label}_cfb64_${ivLabel}`, segmentMode(hBuf, iv, padded, 'cipher'))
        add(`${label}_ofb64_${ivLabel}`, segmentMode(hBuf, iv, padded, 'keystream'))
      }
    }
    return res.status(200).json({ variants: out })
  }

  try {
    const db = await getDb()
    const latest = await db.execute(
      'SELECT measured_at FROM elecom_data ORDER BY measured_at DESC, id DESC LIMIT 1'
    )
    const latestAt = latest.rows && latest.rows[0] ? latest.rows[0].measured_at : null
    const latestUnix = latestAt ? parseJst(latestAt) : null
    // 差分取得。取りこぼし防止に最新測定から1時間重ね、初回は過去30日分。
    // 診断用: body で update_time:"" を指定するとアプリの初回同期と同じ空文字で送る
    const override = req.body && req.body.update_time
    const updateTime =
      override === '' || override === 'now'
        ? override === 'now'
          ? Math.floor(Date.now() / 1000)
          : ''
        : latestUnix !== null
          ? latestUnix - 3600
          : Math.floor(Date.now() / 1000) - 30 * 86400

    const records = await fetchLimbRecords(
      cloudUserId,
      updateTime,
      req.body && req.body.variant
    )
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
    }

    return res.status(200).json({
      fetched: records.length,
      inserted,
      latest_measured_at: latestFetchedAt || latestAt,
    })
  } catch (error) {
    // 認証値を含む可能性のある詳細は出さない。自分で生成した安全な分類だけ返す。
    const message = error && error.message ? String(error.message) : ''
    const safe = /^elecom api (redirect|http \d+|error errcode=[\w-]+( errtxt=[^\d]{0,80})?)$/.test(message)
      ? message
      : 'unknown'
    console.error('elecom-sync failed:', safe)
    return res.status(502).json({
      error: 'エレコムクラウドからの取得に失敗しました',
      detail: safe,
    })
  }
}
