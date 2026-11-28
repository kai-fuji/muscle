import { useCallback, useEffect, useState } from 'react'
import Layout from '../components/Layout'
import BackToBrowse from '../components/BackToBrowse'
import BarcodeScanner from '../components/BarcodeScanner'
import { api } from '../lib/client'

const EMPTY = {
  jan_code: '',
  image_url: '',
  name: '',
  brand: '',
  basis: 'per100g',
  amount_g: '',
  calories: '',
  protein: '',
  fat: '',
  carbs: '',
  source: 'manual',
  memo: '',
}

// 本人の定番食品（カロミルより）。「いつもの食品を登録」で未登録分だけ一括登録する
const SEEDS = [
  { name: 'inバープロテイン ベイクドチョコ', brand: '森永製菓', basis: 'package', amount_g: 42, calories: 199, protein: 15.5, fat: 7.0, carbs: 14.0, memo: 'カロミルより' },
  { name: '白米ご飯', brand: '', basis: 'per100g', amount_g: '', calories: 156, protein: 2.5, fat: 0.3, carbs: 37.1, memo: 'カロミルより' },
  { name: 'ポークカレー（豚バラ・ルーのみ）', brand: '', basis: 'per100g', amount_g: '', calories: 116, protein: 3.0, fat: 10.4, carbs: 7.0, memo: 'カロミルより' },
  { name: 'ソイプロテイン北海道きなこ味', brand: 'ezobolic', basis: 'package', amount_g: 30, calories: 115, protein: 22.8, fat: 1.1, carbs: 3.3, memo: 'カロミルより' },
  { name: 'クレアチン モノハイドレート', brand: 'グロング', basis: 'package', amount_g: 5, calories: 18, protein: 4.5, fat: 0, carbs: 0, memo: 'カロミルより' },
  { name: 'なんでもOK', brand: '', basis: 'package', amount_g: 100, calories: 565, protein: 30, fat: 25, carbs: 55, memo: 'カロミルより（PFCは推定）' },
  { name: 'ベストプライス国産鶏肉使用 肉だんご', brand: 'イオン トップバリュ', basis: 'per100g', amount_g: '', calories: 125, protein: 9.5, fat: 6.5, carbs: 7.0, memo: 'カロミルより（PFCは推定）' },
  { name: '焼上ミニハンバーグ', brand: '業務スーパー', basis: 'package', amount_g: 30, calories: 98, protein: 4.5, fat: 6.5, carbs: 4.5, memo: 'カロミルより（PFCは推定）' },
]

const SOURCE_LABEL = {
  calomeal: 'カロミル',
  label: '成分表示',
  manual: '手入力',
  mext: '食品成分表',
}

export default function Home() {
  const [foods, setFoods] = useState([])
  const [q, setQ] = useState('')
  const [form, setForm] = useState(EMPTY)
  const [editingId, setEditingId] = useState(null)
  const [message, setMessage] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [showScanner, setShowScanner] = useState(false)
  const [seeding, setSeeding] = useState(false)

  const load = useCallback(async (query) => {
    const url = query ? `/api/foods?q=${encodeURIComponent(query)}` : '/api/foods'
    const res = await api(url)
    if (res.ok) setFoods(await res.json())
  }, [])

  useEffect(() => {
    load('')
  }, [load])

  useEffect(() => {
    const t = setTimeout(() => load(q), 300)
    return () => clearTimeout(t)
  }, [q, load])

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }))
  }

  async function submit(e) {
    e.preventDefault()
    setMessage('')
    const url = editingId ? `/api/foods/${editingId}` : '/api/foods'
    const method = editingId ? 'PUT' : 'POST'
    const res = await api(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    })
    const data = await res.json().catch(() => ({}))
    if (res.ok) {
      setMessage(editingId ? '更新しました' : '登録しました')
      setForm(EMPTY)
      setEditingId(null)
      load(q)
    } else {
      setMessage(data.error || '保存に失敗しました')
    }
  }

  function edit(food) {
    setEditingId(food.id)
    setForm({
      jan_code: food.jan_code || '',
      name: food.name || '',
      brand: food.brand || '',
      basis: food.basis || 'per100g',
      amount_g: food.amount_g ?? '',
      calories: food.calories ?? '',
      protein: food.protein ?? '',
      fat: food.fat ?? '',
      carbs: food.carbs ?? '',
      source: food.source || 'manual',
      memo: food.memo || '',
    })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function remove(food) {
    if (!confirm(`「${food.name}」を削除しますか？`)) return
    const res = await api(`/api/foods/${food.id}`, { method: 'DELETE' })
    if (res.ok) {
      if (editingId === food.id) {
        setEditingId(null)
        setForm(EMPTY)
      }
      load(q)
    }
  }

  async function handleScan(code) {
    setShowScanner(false)
    const res = await api(`/api/foods?jan=${encodeURIComponent(code)}`)
    if (res.ok) {
      const rows = await res.json()
      if (rows.length > 0) {
        edit(rows[0])
        setMessage(`JAN ${code} は登録済みです（${rows[0].name}）`)
        return
      }
    }
    setEditingId(null)
    setForm({ ...EMPTY, jan_code: code })
    setMessage(`JAN ${code} は未登録です。このまま登録できます`)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function seedStaples() {
    setSeeding(true)
    setMessage('')
    try {
      const res = await api('/api/foods')
      const existing = res.ok ? await res.json() : []
      const keys = new Set(existing.map((f) => `${f.name}|${f.brand || ''}`))
      let added = 0
      for (const seed of SEEDS) {
        if (keys.has(`${seed.name}|${seed.brand}`)) continue
        const r = await api('/api/foods', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...seed, jan_code: '', source: 'calomeal' }),
        })
        if (r.ok) added++
      }
      setMessage(added > 0 ? `定番食品を${added}件登録しました` : '定番食品はすべて登録済みです')
      load(q)
    } finally {
      setSeeding(false)
    }
  }

  const visible = showAll ? foods : foods.slice(0, 30)

  return (
    <Layout>
      <BackToBrowse />
      <div className="flex gap-2 mb-4">
        <button
          onClick={() => setShowScanner(true)}
          className="flex-1 bg-gradient-to-r from-sleep-teal to-sleep-blue text-white font-bold rounded-2xl py-2.5 text-sm shadow-sm"
        >
          バーコードで登録
        </button>
        <button
          onClick={seedStaples}
          disabled={seeding}
          className="flex-1 bg-white border border-sleep-teal text-[#0077a8] font-bold rounded-2xl py-2.5 text-sm shadow-sm disabled:opacity-50"
        >
          {seeding ? '登録中…' : 'いつもの食品を登録'}
        </button>
      </div>
      <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4">
        <span className="ribbon text-sm mb-3">{editingId ? '食品を編集' : '食品を登録'}</span>
        <form onSubmit={submit} className="grid grid-cols-2 gap-2 text-sm">
          <input
            className="col-span-2 border rounded-2xl px-3 py-2"
            placeholder="名前（必須）例: 冷凍餃子"
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
          />
          <input
            className="border rounded-2xl px-3 py-2"
            placeholder="メーカー・店"
            value={form.brand}
            onChange={(e) => set('brand', e.target.value)}
          />
          <input
            className="border rounded-2xl px-3 py-2"
            placeholder="JANコード（任意）"
            inputMode="numeric"
            value={form.jan_code}
            onChange={(e) => set('jan_code', e.target.value)}
          />
          <select
            className="border rounded-2xl px-3 py-2"
            value={form.basis}
            onChange={(e) => set('basis', e.target.value)}
          >
            <option value="per100g">100gあたり</option>
            <option value="package">1袋・1個あたり</option>
          </select>
          <input
            className="border rounded-2xl px-3 py-2"
            placeholder="内容量 g（1袋あたりの時）"
            inputMode="decimal"
            value={form.amount_g}
            onChange={(e) => set('amount_g', e.target.value)}
          />
          <input
            className="border rounded-2xl px-3 py-2"
            placeholder="カロリー kcal"
            inputMode="decimal"
            value={form.calories}
            onChange={(e) => set('calories', e.target.value)}
          />
          <input
            className="border rounded-2xl px-3 py-2"
            placeholder="たんぱく質 g"
            inputMode="decimal"
            value={form.protein}
            onChange={(e) => set('protein', e.target.value)}
          />
          <input
            className="border rounded-2xl px-3 py-2"
            placeholder="脂質 g"
            inputMode="decimal"
            value={form.fat}
            onChange={(e) => set('fat', e.target.value)}
          />
          <input
            className="border rounded-2xl px-3 py-2"
            placeholder="炭水化物 g"
            inputMode="decimal"
            value={form.carbs}
            onChange={(e) => set('carbs', e.target.value)}
          />
          <select
            className="border rounded-2xl px-3 py-2"
            value={form.source}
            onChange={(e) => set('source', e.target.value)}
          >
            <option value="manual">手入力</option>
            <option value="calomeal">カロミル</option>
            <option value="label">成分表示</option>
            <option value="mext">食品成分表</option>
          </select>
          <input
            className="border rounded-2xl px-3 py-2"
            placeholder="メモ（任意）"
            value={form.memo}
            onChange={(e) => set('memo', e.target.value)}
          />
          <input
            className="border rounded-2xl px-3 py-2 col-span-2"
            placeholder="画像URL（任意）"
            value={form.image_url || ''}
            onChange={(e) => set('image_url', e.target.value)}
          />
          <div className="col-span-2 flex gap-2">
            <button
              type="submit"
              className="flex-1 bg-gradient-to-r from-sleep-teal to-sleep-blue text-white font-bold rounded-2xl py-2"
            >
              {editingId ? '更新する' : '登録する'}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null)
                  setForm(EMPTY)
                }}
                className="px-4 rounded-2xl border font-bold text-slate-500"
              >
                やめる
              </button>
            )}
          </div>
          {message && <p className="col-span-2 text-slate-600">{message}</p>}
        </form>
      </div>

      <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4">
        <span className="ribbon text-sm mb-3">登録済み（{foods.length}件）</span>
        <input
          className="w-full border rounded-2xl px-3 py-2 mb-3 text-base"
          placeholder="名前・メーカーで検索"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <ul className="divide-y">
          {visible.map((food) => (
            <li key={food.id} className="py-2 flex items-start gap-2">
              {food.has_image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/api/food-image?id=${food.id}`} alt="" className="w-11 h-11 rounded-xl object-cover shrink-0 bg-[#f2f2f7] mt-0.5" />
              ) : (
                <span className="w-11 h-11 rounded-xl bg-[#e9e9ee] text-slate-400 shrink-0 flex items-center justify-center text-center leading-tight mt-0.5" style={{ fontSize: 9 }}>No<br />Image</span>
              )}
              <div className="flex-1 min-w-0">
                <div className="font-bold truncate">
                  {food.name}
                  {food.brand && <span className="text-slate-400 font-normal text-sm"> / {food.brand}</span>}
                </div>
                <div className="text-sm text-slate-500">
                  {food.calories} kcal ・ P {food.protein} ・ F {food.fat} ・ C {food.carbs}
                  <span className="text-slate-400">
                    （{food.basis === 'package' ? `1袋${food.amount_g ? ` ${food.amount_g}g` : ''}あたり` : '100gあたり'}）
                  </span>
                </div>
                <div className="text-xs text-slate-400">
                  {food.jan_code ? `JAN ${food.jan_code} ・ ` : ''}
                  {SOURCE_LABEL[food.source] || food.source}
                  {food.memo ? ` ・ ${food.memo}` : ''}
                </div>
              </div>
              <button
                onClick={() => edit(food)}
                className="text-[#0077a8] font-bold text-sm px-2 py-1"
              >
                編集
              </button>
              <button
                onClick={() => remove(food)}
                className="text-sleep-coral font-bold text-sm px-2 py-1"
              >
                削除
              </button>
            </li>
          ))}
          {foods.length === 0 && (
            <li className="py-6 text-center text-slate-400 text-sm">
              まだ登録がありません。上のフォームから最初の1件をどうぞ。
            </li>
          )}
        </ul>
        {foods.length > 30 && (
          <button
            onClick={() => setShowAll((v) => !v)}
            className="w-full mt-2 text-[#0077a8] font-bold text-sm py-2"
          >
            {showAll ? '一部だけ表示に戻す' : `あと${foods.length - 30}件を表示`}
          </button>
        )}
      </div>
      {showScanner && <BarcodeScanner onScan={handleScan} onClose={() => setShowScanner(false)} />}
    </Layout>
  )
}
