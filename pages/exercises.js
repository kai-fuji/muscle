import { useCallback, useEffect, useState } from 'react'
import Layout from '../components/Layout'
import BackToBrowse from '../components/BackToBrowse'
import { api } from '../lib/client'

const CATEGORIES = ['胸', '肩', '腕', '背中', '脚', '腹筋', 'その他']

export default function Exercises() {
  const [rows, setRows] = useState([])
  const [name, setName] = useState('')
  const [category, setCategory] = useState('胸')
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    const res = await api('/api/exercises')
    if (res.ok) setRows(await res.json())
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function submit(e) {
    e.preventDefault()
    setMessage('')
    const res = await api('/api/exercises', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, category }),
    })
    const d = await res.json().catch(() => ({}))
    if (res.ok) {
      setName('')
      load()
    } else {
      setMessage(d.error || '追加に失敗しました')
    }
  }

  async function remove(n) {
    if (!confirm(`種目「${n}」を削除しますか？（過去の記録は消えません）`)) return
    const res = await api(`/api/exercises?name=${encodeURIComponent(n)}`, { method: 'DELETE' })
    if (res.ok) load()
  }

  return (
    <Layout>
      <BackToBrowse />
      <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4">
        <span className="ribbon text-sm mb-3">種目を追加</span>
        <form onSubmit={submit} className="flex gap-2 text-sm">
          <input className="flex-1 border rounded-2xl px-3 py-2" placeholder="種目名" value={name} onChange={(e) => setName(e.target.value)} />
          <select className="border rounded-2xl px-3 py-2" value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <button type="submit" className="bg-gradient-to-r from-sleep-blue to-sleep-deep text-white font-bold rounded-2xl px-4">追加</button>
        </form>
        {message && <p className="text-sm text-sleep-coral mt-2">{message}</p>}
      </div>

      <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4">
        <span className="ribbon text-sm mb-3">種目マスター（{rows.length}件）</span>
        <ul className="divide-y">
          {rows.map((r) => (
            <li key={r.name} className="py-2 flex items-center gap-2 text-sm">
              <span className="font-bold flex-1">{r.name}</span>
              <span className="text-xs bg-sleep-sky/20 text-sleep-deep rounded-full px-2 py-0.5 font-bold">{r.category || 'その他'}</span>
              <button onClick={() => remove(r.name)} className="text-sleep-coral font-bold px-2">削除</button>
            </li>
          ))}
          {rows.length === 0 && <li className="py-6 text-center text-slate-400">種目がありません</li>}
        </ul>
      </div>
    </Layout>
  )
}
