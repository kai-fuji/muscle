// lib/client.js - 画面共通の小物
export function todayStr() {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export async function api(path, options) {
  const res = await fetch(path, options)
  if (res.status === 401) {
    window.location.href = '/login'
    throw new Error('unauthorized')
  }
  return res
}
