// pages/api/elecom-sync.js - エレコムクラウドから部位別測定を自動取得して登録
// Muse の cron が毎日1回叩く想定。既存APIと同じ Bearer 認証必須。
// 本体は lib/elecom-sync-run.js（朝食記録時トリガーと共用）。
import { getDb } from '../../lib/db'
import { requireAuth } from '../../lib/auth'
import { runElecomSync } from '../../lib/elecom-sync-run'

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return
  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }
  try {
    const db = await getDb()
    const result = await runElecomSync(db)
    return res.status(200).json(result)
  } catch (error) {
    if (error && error.code === 'ENV_MISSING') {
      return res.status(500).json({ error: 'ELECOM_CLOUD_USER_ID が未設定です' })
    }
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
