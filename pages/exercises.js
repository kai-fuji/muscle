import { useCallback, useEffect, useState } from 'react'
import Layout from '../components/Layout'
import BackToBrowse from '../components/BackToBrowse'
import Cat from '../components/Cat'
import { api } from '../lib/client'

const CATEGORIES = ['胸', '肩', '腕', '背中', '脚', '腹筋', 'その他']
const CARD = 'bg-white rounded-[20px] shadow-sm border border-black/5 p-4 mb-3'
const INP = 'bg-[#f2f2f7] rounded-[10px] px-3 py-2.5 text-[15px] outline-none'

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
      <h1 className="text-[34px] leading-tight font-extrabold tracking-tight text-[#1c1c1e] mb-4">種目マスター</h1>

      <div className={CARD}>
        <Cat color="#7ac70c">種目を追加</Cat>
        <form onSubmit={submit} className="flex flex-wrap gap-2">
          <input className={`${INP} flex-1 min-w-[140px]`} placeholder="種目名" value={name} onChange={(e) => setName(e.target.value)} />
          <select className={`${INP} w-auto`} value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <button type="submit" className="bg-[#34c759] text-white font-semibold rounded-xl px-[18px] py-2.5">追加</button>
        </form>
        {message && <p className="text-sm text-[#ff3b30] mt-2">{message}</p>}
      </div>

      <div className={CARD}>
        <Cat color="#7ac70c">種目マスター（{rows.length}件）</Cat>
        <ul className="divide-y divide-black/5">
          {rows.map((r) => (
            <li key={r.name} className="py-[11px] flex items-center gap-2">
              <span className="flex-1 font-medium">{r.name}</span>
              <span className="text-xs bg-[#f2f2f7] text-slate-500 rounded-lg px-2 py-0.5 font-semibold">{r.category || 'その他'}</span>
              <button onClick={() => remove(r.name)} className="text-[#ff3b30] text-[13px] font-semibold px-1">削除</button>
            </li>
          ))}
          {rows.length === 0 && <li className="py-6 text-center text-slate-400">種目がありません</li>}
        </ul>
      </div>
    </Layout>
  )
}
