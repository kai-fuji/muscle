import { useRef, useState } from 'react'
import Layout from '../components/Layout'
import BackToBrowse from '../components/BackToBrowse'
import { api } from '../lib/client'

// v1のデータ管理＋インポートを移植: JSONエクスポート（バックアップ）と復元
export default function DataManagement() {
  const [message, setMessage] = useState('')
  const fileRef = useRef(null)

  async function download() {
    setMessage('')
    const res = await api('/api/export')
    if (!res.ok) {
      setMessage('エクスポートに失敗しました')
      return
    }
    const data = await res.json()
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `muscle-v2-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    setMessage('バックアップをダウンロードしました')
  }

  async function onFile(e) {
    const file = e.target.files && e.target.files[0]
    if (!file) return
    setMessage('インポート中...')
    try {
      const text = await file.text()
      const json = JSON.parse(text)
      const res = await api('/api/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(json),
      })
      const d = await res.json().catch(() => ({}))
      if (res.ok) {
        const counts = Object.entries(d.imported || {})
          .map(([k, v]) => `${k}: ${v}件`)
          .join(' / ')
        setMessage(`インポートしました（${counts}）`)
      } else {
        setMessage(d.error || 'インポートに失敗しました')
      }
    } catch {
      setMessage('ファイルの読み込みに失敗しました。エクスポートしたJSONを選んでください')
    }
    e.target.value = ''
  }

  return (
    <Layout>
      <BackToBrowse />
      <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4">
        <span className="ribbon text-sm mb-3">データエクスポート</span>
        <p className="text-sm text-slate-500 mb-3">
          体重・栄養・トレーニング・種目・InBody・食品DBの全データをJSONでダウンロードします（バックアップ用）。
        </p>
        <button onClick={download} className="w-full bg-gradient-to-r from-sleep-blue to-sleep-deep text-white font-bold rounded-2xl py-2">
          バックアップをダウンロード
        </button>
      </div>

      <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4">
        <span className="ribbon text-sm mb-3">データインポート</span>
        <p className="text-sm text-slate-500 mb-3">
          エクスポートしたJSONから復元します。同じ日付・キーの記録は上書きされます。
        </p>
        <input ref={fileRef} type="file" accept="application/json" className="hidden" onChange={onFile} />
        <button onClick={() => fileRef.current && fileRef.current.click()} className="w-full border-2 border-sleep-blue text-sleep-deep font-bold rounded-2xl py-2">
          JSONファイルを選んで復元
        </button>
        {message && <p className="text-sm text-slate-600 mt-3">{message}</p>}
      </div>

      <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4">
        <span className="ribbon text-sm mb-3">データの安全性</span>
        <p className="text-sm text-slate-500">
          データは v1 と同じデータベース（Turso）に保存されています。v2 をやめても v1 からそのまま使えます。
          定期的にバックアップを取っておくと安心です。
        </p>
      </div>
    </Layout>
  )
}
