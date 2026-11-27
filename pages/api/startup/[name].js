// pages/api/startup/[name].js - 起動画像の配信（lib/startup-data.js のBase64をPNGで返す）
// 例: /api/startup/1290x2796.png
import { STARTUP_PNG } from '../../../lib/startup-data'

export default function handler(req, res) {
  const name = String(req.query.name || '').replace(/\.png$/, '')
  const b64 = STARTUP_PNG[name]
  if (!b64) return res.status(404).send('not found')
  const buf = Buffer.from(b64, 'base64')
  res.setHeader('Content-Type', 'image/png')
  res.setHeader('Cache-Control', 'public, max-age=86400')
  return res.status(200).send(buf)
}
