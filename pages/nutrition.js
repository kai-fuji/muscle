import { useCallback, useEffect, useMemo, useState } from 'react'
import Layout from '../components/Layout'
import BarcodeScanner from '../components/BarcodeScanner'
import { api, todayStr } from '../lib/client'

// 栄養画面（カロミル式）
// - 日次サマリー: カロリー＋PFCバーのみ（糖質・食物繊維・塩分は表示しない）
// - 食事区分（朝食/昼食/夕食/間食）ごとにアイテム明細を持ち、合計は nutrition テーブルへAPI側で同期される
// - 追加フロー: 履歴／検索／バーコード → 量指定シート（グラム⇔％ 連動）→ 即保存
// - アイテムの無い過去日は従来の日次合計＋PFCバーだけ表示する

const MEALS = ['朝食', '昼食', '夕食', '間食']
const DEFAULT_GOALS = { calories: 2350, protein: 117.5, fat: 52.2, carbs: 352.5 }
const GOALS_KEY = 'mv3-nutrition-goals'
const PERCENT_CHIPS = [50, 75, 100, 150, 200, 300]
const ORANGE = '#ff9500'

function round1(v) {
  return Math.round((v || 0) * 10) / 10
}

function shiftDate(dateStr, delta) {
  const d = new Date(`${dateStr}T00:00:00`)
  d.setDate(d.getDate() + delta)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function itemPercent(item) {
  if (item.percent != null) return Math.round(item.percent)
  if (item.base_g && item.grams) return Math.round((item.grams / item.base_g) * 100)
  return null
}

// 食品（foods）→ 量指定シートの基準情報
function foodSource(food) {
  const base_g = food.basis === 'package' ? food.amount_g || 100 : 100
  return {
    food_id: food.id,
    name: food.name,
    brand: food.brand || '',
    jan_code: food.jan_code || null,
    base_label: food.basis === 'package' ? `1袋・1個${food.amount_g ? ` ${food.amount_g}g` : ''}` : '100g',
    base_g,
    base: {
      calories: food.calories || 0,
      protein: food.protein || 0,
      fat: food.fat || 0,
      carbs: food.carbs || 0,
    },
  }
}

// 履歴アイテム／既存アイテム → 量指定シートの基準情報（保存済み栄養素を基準量あたりへ戻す）
function itemSource(item) {
  const base_g = item.base_g || item.grams || 100
  const grams = item.grams || base_g
  const f = grams > 0 ? base_g / grams : 1
  return {
    food_id: item.food_id || null,
    name: item.name,
    brand: item.brand || '',
    jan_code: item.jan_code || null,
    base_label: item.base_label || (base_g ? `${base_g}g` : ''),
    base_g,
    base: {
      calories: (item.calories || 0) * f,
      protein: (item.protein || 0) * f,
      fat: (item.fat || 0) * f,
      carbs: (item.carbs || 0) * f,
    },
  }
}

function Bar({ label, value, goal, unit, color }) {
  const over = goal > 0 && value > goal
  const pct = goal > 0 ? Math.min(100, (value / goal) * 100) : 0
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-bold text-slate-500">{label}</span>
        <span className={over ? 'font-bold text-[#ff453a]' : 'font-bold'}>
          {unit === 'kcal' ? Math.round(value) : round1(value)}
          <span className="text-slate-400 font-semibold text-xs"> / {goal}{unit} {over ? '超過' : ''}</span>
        </span>
      </div>
      <div className="h-2 bg-black/5 rounded-full mt-1 overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: over ? '#ff453a' : color }} />
      </div>
    </div>
  )
}

export default function Nutrition() {
  const [date, setDate] = useState(todayStr())
  const [items, setItems] = useState([])
  const [dayTotal, setDayTotal] = useState(null) // nutrition テーブルの日次合計（アイテムが無い日用）
  const [goals, setGoals] = useState(DEFAULT_GOALS)
  const [editingGoals, setEditingGoals] = useState(false)
  const [message, setMessage] = useState('')

  // 追加シート
  const [addMeal, setAddMeal] = useState(null) // null=閉じている
  const [tab, setTab] = useState('history')
  const [historyItems, setHistoryItems] = useState([])
  const [fq, setFq] = useState('')
  const [fresults, setFresults] = useState([])
  const [showScanner, setShowScanner] = useState(false)
  const [barcodeMsg, setBarcodeMsg] = useState('')

  // 量指定シート: {mode:'new'|'edit', itemId?, meal, source}
  const [amount, setAmount] = useState(null)

  // 手入力の合計調整
  const [manual, setManual] = useState({ calories: '', protein: '', fat: '', carbs: '' })

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(GOALS_KEY) || 'null')
      if (saved) setGoals({ ...DEFAULT_GOALS, ...saved })
    } catch {}
  }, [])

  const loadDay = useCallback(async (d) => {
    const [itemsRes, totalsRes] = await Promise.all([api(`/api/nutrition-items?date=${d}`), api('/api/nutrition')])
    if (itemsRes.ok) setItems(await itemsRes.json())
    if (totalsRes.ok) {
      const rows = await totalsRes.json()
      const day = rows.filter((r) => r.date === d)
      if (day.length) {
        setDayTotal({
          calories: day.reduce((s, r) => s + (r.calories || 0), 0),
          protein: day.reduce((s, r) => s + (r.protein || 0), 0),
          fat: day.reduce((s, r) => s + (r.fat || 0), 0),
          carbs: day.reduce((s, r) => s + (r.carbs || 0), 0),
        })
      } else {
        setDayTotal(null)
      }
    }
  }, [])

  useEffect(() => {
    loadDay(date)
  }, [date, loadDay])

  const totals = useMemo(() => {
    if (items.length > 0) {
      return {
        calories: items.reduce((s, i) => s + (i.calories || 0), 0),
        protein: items.reduce((s, i) => s + (i.protein || 0), 0),
        fat: items.reduce((s, i) => s + (i.fat || 0), 0),
        carbs: items.reduce((s, i) => s + (i.carbs || 0), 0),
      }
    }
    return dayTotal || { calories: 0, protein: 0, fat: 0, carbs: 0 }
  }, [items, dayTotal])

  useEffect(() => {
    setManual({
      calories: totals.calories ? Math.round(totals.calories) : '',
      protein: totals.protein ? round1(totals.protein) : '',
      fat: totals.fat ? round1(totals.fat) : '',
      carbs: totals.carbs ? round1(totals.carbs) : '',
    })
  }, [totals])

  // 履歴タブを開いたら履歴を取得
  useEffect(() => {
    if (addMeal && tab === 'history') {
      ;(async () => {
        const res = await api('/api/nutrition-items?history=1')
        if (res.ok) setHistoryItems(await res.json())
      })()
    }
  }, [addMeal, tab])

  // 食品検索
  useEffect(() => {
    if (!addMeal || tab !== 'search') return
    if (!fq) {
      setFresults([])
      return
    }
    const t = setTimeout(async () => {
      const res = await api(`/api/foods?q=${encodeURIComponent(fq)}`)
      if (res.ok) setFresults((await res.json()).slice(0, 10))
    }, 250)
    return () => clearTimeout(t)
  }, [fq, addMeal, tab])

  function openAdd(meal) {
    setAddMeal(meal)
    setTab('history')
    setBarcodeMsg('')
    setMessage('')
  }

  async function quickAdd(hist) {
    const res = await api('/api/nutrition-items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date,
        meal: addMeal,
        food_id: hist.food_id || null,
        name: hist.name,
        brand: hist.brand || '',
        jan_code: hist.jan_code || null,
        base_label: hist.base_label || '',
        base_g: hist.base_g,
        grams: hist.grams,
        percent: hist.percent,
        calories: hist.calories,
        protein: hist.protein,
        fat: hist.fat,
        carbs: hist.carbs,
      }),
    })
    if (res.ok) {
      setAddMeal(null)
      loadDay(date)
    } else {
      setMessage('追加に失敗しました')
    }
  }

  async function handleScan(code) {
    setShowScanner(false)
    const res = await api(`/api/foods?jan=${encodeURIComponent(code)}`)
    if (res.ok) {
      const rows = await res.json()
      if (rows.length > 0) {
        setAmount({ mode: 'new', meal: addMeal, source: foodSource(rows[0]) })
        return
      }
    }
    setBarcodeMsg(`JAN ${code} は未登録です。食品DBタブから登録できます。`)
  }

  async function deleteItem(item) {
    if (!confirm(`「${item.name}」を削除しますか？`)) return
    const res = await api(`/api/nutrition-items?id=${item.id}`, { method: 'DELETE' })
    if (res.ok) {
      setAmount(null)
      loadDay(date)
    }
  }

  async function saveManual(e) {
    e.preventDefault()
    const res = await api('/api/nutrition', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date, ...manual }),
    })
    if (res.ok) {
      setMessage('合計を保存しました')
      loadDay(date)
    } else {
      const d = await res.json().catch(() => ({}))
      setMessage(d.error || '保存に失敗しました')
    }
  }

  function saveGoals() {
    localStorage.setItem(GOALS_KEY, JSON.stringify(goals))
    setEditingGoals(false)
  }

  const remaining = Math.round(goals.calories - totals.calories)
  const cardCls = 'bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4'

  return (
    <Layout>
      {/* 日付切替 */}
      <div className="flex items-center justify-between mb-3">
        <button onClick={() => setDate(shiftDate(date, -1))} className="w-9 h-9 rounded-full bg-white shadow-sm border border-black/5 font-bold text-slate-500">‹</button>
        <input
          type="date"
          value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          className="bg-transparent font-extrabold text-lg text-center"
        />
        <button onClick={() => setDate(shiftDate(date, 1))} className="w-9 h-9 rounded-full bg-white shadow-sm border border-black/5 font-bold text-slate-500">›</button>
      </div>

      {/* サマリー */}
      <div className={cardCls}>
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-baseline gap-1">
              <span className={`text-[34px] leading-none font-extrabold ${totals.calories > goals.calories ? 'text-[#ff453a]' : ''}`}>
                {Math.round(totals.calories)}
              </span>
              <span className="text-slate-400 font-bold text-sm">/ {goals.calories} kcal</span>
            </div>
            <div className="text-sm font-bold mt-1" style={{ color: remaining >= 0 ? ORANGE : '#ff453a' }}>
              {remaining >= 0 ? `あと ${remaining} kcal` : `${-remaining} kcal 超過`}
            </div>
          </div>
          <button onClick={() => setEditingGoals((v) => !v)} className="text-xs font-bold text-slate-400 border border-black/10 rounded-full px-3 py-1.5">
            目標を編集
          </button>
        </div>
        <div className="h-2.5 bg-black/5 rounded-full mt-3 mb-4 overflow-hidden">
          <div
            className="h-full rounded-full"
            style={{
              width: `${goals.calories > 0 ? Math.min(100, (totals.calories / goals.calories) * 100) : 0}%`,
              background: totals.calories > goals.calories ? '#ff453a' : ORANGE,
            }}
          />
        </div>
        <div className="space-y-3">
          <Bar label="たんぱく質" value={totals.protein} goal={goals.protein} unit="g" color="#ff2d55" />
          <Bar label="脂質" value={totals.fat} goal={goals.fat} unit="g" color="#ffd60a" />
          <Bar label="炭水化物" value={totals.carbs} goal={goals.carbs} unit="g" color="#5ac8fa" />
        </div>
        {editingGoals && (
          <div className="mt-4 bg-[#f2f2f7] rounded-2xl p-3">
            <div className="grid grid-cols-4 gap-2 text-sm">
              {[
                ['calories', 'kcal'],
                ['protein', 'P g'],
                ['fat', 'F g'],
                ['carbs', 'C g'],
              ].map(([key, label]) => (
                <label key={key} className="block">
                  <span className="text-xs text-slate-400 font-bold">{label}</span>
                  <input
                    className="w-full border border-black/10 rounded-xl px-2 py-1.5 bg-white"
                    inputMode="decimal"
                    value={goals[key]}
                    onChange={(e) => setGoals((g) => ({ ...g, [key]: parseFloat(e.target.value) || 0 }))}
                  />
                </label>
              ))}
            </div>
            <button onClick={saveGoals} className="w-full mt-2 text-white font-bold rounded-xl py-2 text-sm" style={{ background: ORANGE }}>
              目標を保存
            </button>
          </div>
        )}
      </div>

      {/* 食事区分ごとの明細 */}
      {MEALS.map((meal) => {
        const mealItems = items.filter((i) => i.meal === meal)
        const subtotal = mealItems.reduce((s, i) => s + (i.calories || 0), 0)
        return (
          <div key={meal} className={cardCls}>
            <div className="flex items-center justify-between mb-1">
              <span className="font-extrabold">{meal}</span>
              <span className="text-sm font-bold text-slate-400">{Math.round(subtotal)} kcal</span>
              <button
                onClick={() => openAdd(meal)}
                className="w-8 h-8 rounded-full text-white font-bold text-lg leading-none"
                style={{ background: ORANGE }}
                aria-label={`${meal}に追加`}
              >
                ＋
              </button>
            </div>
            {mealItems.length === 0 ? (
              <p className="text-sm text-slate-400 py-1">記録なし</p>
            ) : (
              <ul className="divide-y">
                {mealItems.map((item) => {
                  const pct = itemPercent(item)
                  return (
                    <li key={item.id}>
                      <button
                        onClick={() => setAmount({ mode: 'edit', itemId: item.id, meal: item.meal, source: itemSource(item), initItem: item })}
                        className="w-full py-2 flex items-center gap-2 text-left"
                      >
                        <span className="flex-1 min-w-0">
                          <span className="block font-bold truncate">{item.name}</span>
                          <span className="block text-xs text-slate-400">
                            {item.brand ? `${item.brand} ・ ` : ''}
                            {item.grams != null ? `${round1(item.grams)}g` : ''}
                            {pct != null ? `（${pct}%）` : ''}
                          </span>
                        </span>
                        <span className="text-sm font-bold">{Math.round(item.calories)} kcal</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )
      })}

      <button
        onClick={() => openAdd('朝食')}
        className="w-full text-white font-bold rounded-2xl py-3.5 mb-4 shadow-sm"
        style={{ background: ORANGE }}
      >
        ＋ 食事を記録
      </button>

      {items.length === 0 && dayTotal && (
        <p className="text-xs text-slate-400 mb-3">この日は合計のみ記録されています（明細なし）。</p>
      )}

      {/* 手入力の合計調整 */}
      <details className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4">
        <summary className="text-sm font-bold text-slate-500 cursor-pointer">手入力で合計を調整</summary>
        <form onSubmit={saveManual} className="grid grid-cols-4 gap-2 text-sm mt-3">
          {[
            ['calories', 'kcal'],
            ['protein', 'P (g)'],
            ['fat', 'F (g)'],
            ['carbs', 'C (g)'],
          ].map(([key, label]) => (
            <label key={key} className="block">
              <span className="text-xs text-slate-400 font-bold">{label}</span>
              <input
                className="w-full border border-black/10 rounded-2xl px-3 py-2"
                inputMode="decimal"
                value={manual[key]}
                onChange={(e) => setManual((m) => ({ ...m, [key]: e.target.value }))}
              />
            </label>
          ))}
          <button type="submit" className="col-span-4 bg-slate-700 text-white font-bold rounded-2xl py-2">
            合計を保存
          </button>
          <p className="col-span-4 text-xs text-slate-400">明細がある日に使うと、その日の合計だけを上書きします（明細は残ります）。</p>
        </form>
      </details>
      {message && <p className="text-sm text-slate-600 mb-4">{message}</p>}

      {/* 追加シート */}
      {addMeal && (
        <div className="fixed inset-0 z-40 bg-black/50 flex items-end sm:items-center justify-center" onClick={() => setAddMeal(null)}>
          <div
            className="bg-white w-full sm:max-w-md rounded-t-[22px] sm:rounded-[22px] p-4 max-h-[88vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <span className="font-extrabold">{addMeal}に追加</span>
              <div className="flex items-center gap-2">
                <select value={addMeal} onChange={(e) => setAddMeal(e.target.value)} className="border border-black/10 rounded-xl px-2 py-1 text-sm font-bold">
                  {MEALS.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
                <button onClick={() => setAddMeal(null)} className="text-slate-400 font-bold text-xl px-2" aria-label="閉じる">×</button>
              </div>
            </div>

            <div className="flex bg-black/5 rounded-full p-1 mb-3">
              {[
                ['history', '履歴'],
                ['search', '検索'],
                ['barcode', 'バーコード'],
              ].map(([t, label]) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`flex-1 rounded-full py-1.5 text-sm font-bold ${tab === t ? 'bg-white shadow-sm' : 'text-slate-500'}`}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === 'history' && (
              <ul className="divide-y">
                {historyItems.map((h) => (
                  <li key={h.id} className="py-2 flex items-center gap-2">
                    <button
                      className="flex-1 min-w-0 text-left"
                      onClick={() => setAmount({ mode: 'new', meal: addMeal, source: itemSource(h), initItem: h })}
                    >
                      <span className="block text-xs text-slate-400">{h.brand || ''}</span>
                      <span className="block font-bold truncate">{h.name}</span>
                      <span className="block text-xs text-slate-400">
                        {h.date} ・ {h.grams != null ? `${round1(h.grams)}g` : ''}
                        {itemPercent(h) != null ? `（${itemPercent(h)}%）` : ''}
                      </span>
                    </button>
                    <span className="text-sm font-bold whitespace-nowrap">{Math.round(h.calories)} kcal</span>
                    <button
                      onClick={() => quickAdd(h)}
                      className="w-8 h-8 rounded-full text-white font-bold text-lg leading-none shrink-0"
                      style={{ background: ORANGE }}
                      aria-label="同じ量で追加"
                    >
                      ＋
                    </button>
                  </li>
                ))}
                {historyItems.length === 0 && (
                  <li className="py-6 text-center text-slate-400 text-sm">履歴がありません。検索タブから追加すると履歴に残ります。</li>
                )}
              </ul>
            )}

            {tab === 'search' && (
              <div>
                <input
                  className="w-full border border-black/10 rounded-2xl px-3 py-2 text-sm mb-2"
                  placeholder="食品名で検索（食品DBから）"
                  value={fq}
                  onChange={(e) => setFq(e.target.value)}
                />
                <ul className="divide-y">
                  {fresults.map((food) => (
                    <li key={food.id}>
                      <button
                        className="w-full py-2 flex items-center gap-2 text-left"
                        onClick={() => setAmount({ mode: 'new', meal: addMeal, source: foodSource(food) })}
                      >
                        <span className="flex-1 min-w-0">
                          <span className="block font-bold truncate">{food.name}</span>
                          <span className="block text-xs text-slate-400">
                            {food.brand ? `${food.brand} ・ ` : ''}
                            {food.basis === 'package' ? `1袋・1個${food.amount_g ? ` ${food.amount_g}g` : ''}` : '100g'}あたり
                          </span>
                        </span>
                        <span className="text-sm font-bold whitespace-nowrap">
                          {food.calories} kcal
                          <span className="block text-xs text-slate-400 font-semibold">P{food.protein} F{food.fat} C{food.carbs}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                  {fq && fresults.length === 0 && (
                    <li className="py-4 text-center text-slate-400 text-sm">見つかりませんでした。食品DBタブから登録できます。</li>
                  )}
                </ul>
              </div>
            )}

            {tab === 'barcode' && (
              <div>
                <button
                  onClick={() => setShowScanner(true)}
                  className="w-full text-white font-bold rounded-2xl py-3"
                  style={{ background: ORANGE }}
                >
                  バーコードを読み取る
                </button>
                {barcodeMsg && <p className="text-sm text-slate-600 mt-3">{barcodeMsg}</p>}
                <p className="text-xs text-slate-400 mt-2">読み取ったJANで食品DBを検索します。未登録なら食品DBタブでJAN入りのまま登録できます。</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 量指定シート */}
      {amount && (
        <AmountSheet
          key={`${amount.mode}-${amount.itemId || amount.source.name}`}
          target={amount}
          onClose={() => setAmount(null)}
          onSaved={() => {
            setAmount(null)
            setAddMeal(null)
            loadDay(date)
          }}
          onDelete={amount.mode === 'edit' ? () => deleteItem(amount.initItem) : null}
          date={date}
        />
      )}

      {showScanner && <BarcodeScanner onScan={handleScan} onClose={() => setShowScanner(false)} />}
    </Layout>
  )
}

function AmountSheet({ target, onClose, onSaved, onDelete, date }) {
  const { source } = target
  const base_g = source.base_g || 100
  const initGrams = target.initItem?.grams ?? base_g
  const [grams, setGrams] = useState(String(initGrams))
  const [percent, setPercent] = useState(String(Math.round((initGrams / base_g) * 100)))
  const [saving, setSaving] = useState(false)

  const g = parseFloat(grams) || 0
  const ratio = base_g > 0 ? g / base_g : 0
  const preview = {
    calories: source.base.calories * ratio,
    protein: source.base.protein * ratio,
    fat: source.base.fat * ratio,
    carbs: source.base.carbs * ratio,
  }

  function changeGrams(v) {
    setGrams(v)
    const gv = parseFloat(v)
    if (!Number.isNaN(gv) && base_g > 0) setPercent(String(Math.round((gv / base_g) * 100)))
  }
  function changePercent(v) {
    setPercent(v)
    const pv = parseFloat(v)
    if (!Number.isNaN(pv)) setGrams(String(round1((base_g * pv) / 100)))
  }

  async function save() {
    setSaving(true)
    const body = {
      grams: g,
      percent: base_g > 0 ? Math.round((g / base_g) * 100) : null,
      calories: Math.round(preview.calories),
      protein: round1(preview.protein),
      fat: round1(preview.fat),
      carbs: round1(preview.carbs),
    }
    let res
    if (target.mode === 'edit') {
      res = await api('/api/nutrition-items', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: target.itemId, ...body }),
      })
    } else {
      res = await api('/api/nutrition-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date,
          meal: target.meal,
          food_id: source.food_id,
          name: source.name,
          brand: source.brand,
          jan_code: source.jan_code,
          base_label: source.base_label,
          base_g,
          ...body,
        }),
      })
    }
    setSaving(false)
    if (res.ok) onSaved()
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div
        className="bg-white w-full sm:max-w-md rounded-t-[22px] sm:rounded-[22px] p-4 max-h-[88vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between mb-1">
          <div className="min-w-0">
            <div className="font-extrabold truncate">{source.name}</div>
            <div className="text-xs text-slate-400">
              {source.brand ? `${source.brand} ・ ` : ''}基準: {source.base_label || `${base_g}g`}（{Math.round(source.base.calories)} kcal）
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 font-bold text-xl px-2" aria-label="閉じる">×</button>
        </div>

        <div className="grid grid-cols-2 gap-2 mt-3">
          <label className="block">
            <span className="text-xs text-slate-400 font-bold">量（g）</span>
            <input
              className="w-full border border-black/10 rounded-2xl px-3 py-2.5 text-lg font-bold"
              inputMode="decimal"
              value={grams}
              onChange={(e) => changeGrams(e.target.value)}
            />
          </label>
          <label className="block">
            <span className="text-xs text-slate-400 font-bold">基準比（％）</span>
            <input
              className="w-full border border-black/10 rounded-2xl px-3 py-2.5 text-lg font-bold"
              inputMode="decimal"
              value={percent}
              onChange={(e) => changePercent(e.target.value)}
            />
          </label>
        </div>

        <div className="flex gap-1.5 mt-2">
          {PERCENT_CHIPS.map((p) => (
            <button
              key={p}
              onClick={() => changePercent(String(p))}
              className={`flex-1 rounded-full py-1.5 text-sm font-bold border ${
                Math.round((g / base_g) * 100) === p
                  ? 'text-white border-transparent'
                  : 'border-black/10 text-slate-500'
              }`}
              style={Math.round((g / base_g) * 100) === p ? { background: ORANGE } : {}}
            >
              {p}%
            </button>
          ))}
        </div>

        <div className="bg-[#f2f2f7] rounded-2xl p-3 mt-3 flex justify-around text-center">
          <div><div className="text-xl font-extrabold">{Math.round(preview.calories)}</div><div className="text-xs text-slate-400 font-bold">kcal</div></div>
          <div><div className="text-xl font-extrabold">{round1(preview.protein)}g</div><div className="text-xs text-slate-400 font-bold">たんぱく質</div></div>
          <div><div className="text-xl font-extrabold">{round1(preview.fat)}g</div><div className="text-xs text-slate-400 font-bold">脂質</div></div>
          <div><div className="text-xl font-extrabold">{round1(preview.carbs)}g</div><div className="text-xs text-slate-400 font-bold">炭水化物</div></div>
        </div>

        <button
          onClick={save}
          disabled={saving || g <= 0}
          className="w-full text-white font-bold rounded-2xl py-3 mt-3 disabled:opacity-50"
          style={{ background: ORANGE }}
        >
          {target.mode === 'edit' ? '変更を保存' : '追加する'}
        </button>
        {onDelete && (
          <button onClick={onDelete} className="w-full text-[#ff453a] font-bold rounded-2xl py-2.5 mt-2 border border-[#ff453a]/40">
            この記録を削除
          </button>
        )}
      </div>
    </div>
  )
}
