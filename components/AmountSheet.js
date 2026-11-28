import { useState } from 'react'
import { api } from '../lib/client'

// 量指定シート（グラム⇔％ 連動）と、食品／履歴アイテムを基準情報へ変換するヘルパー
// 栄養画面（記録の編集）と記録画面（追加）の両方から使う

export const PERCENT_CHIPS = [50, 75, 100, 150, 200, 300]
export const ORANGE = '#ff9500'

export function round1(v) {
  return Math.round((v || 0) * 10) / 10
}

// 食品（foods）→ 量指定シートの基準情報
export function foodSource(food) {
  const base_g = food.basis === 'package' ? food.amount_g || 100 : 100
  return {
    food_id: food.id,
    name: food.name,
    brand: food.brand || '',
    jan_code: food.jan_code || null,
    image_url: food.image_url || null,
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
export function itemSource(item) {
  const base_g = item.base_g || item.grams || 100
  const grams = item.grams || base_g
  const f = grams > 0 ? base_g / grams : 1
  return {
    food_id: item.food_id || null,
    name: item.name,
    brand: item.brand || '',
    jan_code: item.jan_code || null,
    image_url: item.image_url || null,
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

export default function AmountSheet({ target, onClose, onSaved, onDelete, date }) {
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
          image_url: source.image_url || null,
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
