import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/router'
import BarcodeScanner from '../components/BarcodeScanner'
import AmountSheet, { foodSource, itemSource, round1, ORANGE } from '../components/AmountSheet'
import { api, todayStr } from '../lib/client'

// 食事を記録する画面（カロミル式・全画面）
// - 栄養画面の「＋」や「食事を記録」から遷移してくる（?date=YYYY-MM-DD&meal=朝食）
// - タブは 履歴／検索 の2つ。右上にバーコード読み取りとAI（シロに頼む）
// - 行タップ→量指定シート、＋ボタン→基準量のまま即追加。追加しても画面は留まり、×か完了で栄養画面へ戻る

const MEALS = ['朝食', '昼食', '夕食', '間食']
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']

function shiftDate(dateStr, delta) {
  const d = new Date(`${dateStr}T00:00:00`)
  d.setDate(d.getDate() + delta)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function dateLabel(dateStr) {
  const today = todayStr()
  const rel = dateStr === today ? '今日' : dateStr === shiftDate(today, -1) ? '昨日' : dateStr === shiftDate(today, 1) ? '明日' : ''
  const d = new Date(`${dateStr}T00:00:00`)
  return `${rel ? `${rel} ` : ''}${d.getMonth() + 1}/${d.getDate()} (${WEEKDAYS[d.getDay()]})`
}

function itemPercent(item) {
  if (item.percent != null) return Math.round(item.percent)
  if (item.base_g && item.grams) return Math.round((item.grams / item.base_g) * 100)
  return null
}

function Thumb({ foodId, hasImage }) {
  if (foodId && hasImage) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={`/api/food-image?id=${foodId}`} alt="" className="w-11 h-11 rounded-xl object-cover shrink-0 bg-[#f2f2f7]" />
  }
  return (
    <span className="w-11 h-11 rounded-xl bg-[#e9e9ee] text-slate-400 shrink-0 flex items-center justify-center text-center leading-tight" style={{ fontSize: 9 }}>
      No
      <br />
      Image
    </span>
  )
}

function BarcodeIcon() {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#334155" strokeWidth="1.7" strokeLinecap="round">
      <path d="M3 8V5.5A2.5 2.5 0 0 1 5.5 3H8" />
      <path d="M16 3h2.5A2.5 2.5 0 0 1 21 5.5V8" />
      <path d="M21 16v2.5a2.5 2.5 0 0 1-2.5 2.5H16" />
      <path d="M8 21H5.5A2.5 2.5 0 0 1 3 18.5V16" />
      <path d="M7 8v8M10.5 8v8M13.5 8v8M17 8v8" strokeWidth="1.5" />
    </svg>
  )
}

export default function NutritionAdd() {
  const router = useRouter()
  const [ready, setReady] = useState(false)
  const [date, setDate] = useState(todayStr())
  const [meal, setMeal] = useState('朝食')
  const [tab, setTab] = useState('history')
  const [historyItems, setHistoryItems] = useState([])
  const [fq, setFq] = useState('')
  const [fresults, setFresults] = useState([])
  const [searched, setSearched] = useState(false)
  const [amount, setAmount] = useState(null)
  const [showScanner, setShowScanner] = useState(false)
  const [barcodeMsg, setBarcodeMsg] = useState('')
  const [showAi, setShowAi] = useState(false)
  const [toast, setToast] = useState('')
  const [copied, setCopied] = useState(false)
  const toastTimer = useRef(null)

  useEffect(() => {
    if (!router.isReady) return
    if (router.query.date) setDate(router.query.date)
    if (router.query.meal && MEALS.includes(router.query.meal)) setMeal(router.query.meal)
    setReady(true)
  }, [router.isReady, router.query.date, router.query.meal])

  const loadHistory = useCallback(async () => {
    // 前回の履歴を即時表示し、裏で最新に差し替える（当日分と同じ方式）
    try {
      const cached = JSON.parse(localStorage.getItem('mv3-nutrition-history-v1') || 'null')
      if (Array.isArray(cached) && cached.length) setHistoryItems(cached)
    } catch {}
    const res = await api('/api/nutrition-items?history=1&limit=150')
    if (res.ok) {
      const data = await res.json()
      setHistoryItems(data)
      try {
        localStorage.setItem('mv3-nutrition-history-v1', JSON.stringify(data))
      } catch {}
    }
  }, [])

  useEffect(() => {
    loadHistory()
  }, [loadHistory])

  // 検索（入力したら自動で検索タブへ）
  useEffect(() => {
    if (!fq) {
      setFresults([])
      setSearched(false)
      return
    }
    setTab('search')
    const t = setTimeout(async () => {
      const res = await api(`/api/foods?q=${encodeURIComponent(fq)}`)
      if (res.ok) {
        setFresults((await res.json()).slice(0, 30))
        setSearched(true)
      }
    }, 250)
    return () => clearTimeout(t)
  }, [fq])

  function showToast(msg) {
    setToast(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 2200)
  }

  function goBack() {
    router.push(`/nutrition?date=${date}`)
  }

  async function postItem(body) {
    const res = await api('/api/nutrition-items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date, meal, ...body }),
    })
    if (res.ok) {
      showToast('追加しました')
      loadHistory()
    } else {
      showToast('追加に失敗しました')
    }
  }

  // 履歴の＋：前回と同じ量で即追加
  function quickAddHistory(h) {
    postItem({
      food_id: h.food_id || null,
      name: h.name,
      brand: h.brand || '',
      jan_code: h.jan_code || null,
      base_label: h.base_label || '',
      base_g: h.base_g,
      grams: h.grams,
      percent: h.percent,
      calories: h.calories,
      protein: h.protein,
      fat: h.fat,
      carbs: h.carbs,
    })
  }

  // 検索結果の＋：基準量（100%）で即追加
  function quickAddFood(food) {
    const s = foodSource(food)
    postItem({
      food_id: s.food_id,
      name: s.name,
      brand: s.brand,
      jan_code: s.jan_code,
      base_label: s.base_label,
      base_g: s.base_g,
      grams: s.base_g,
      percent: 100,
      calories: Math.round(s.base.calories),
      protein: round1(s.base.protein),
      fat: round1(s.base.fat),
      carbs: round1(s.base.carbs),
    })
  }

  async function handleScan(code) {
    setShowScanner(false)
    const res = await api(`/api/foods?jan=${encodeURIComponent(code)}`)
    if (res.ok) {
      const rows = await res.json()
      if (rows.length > 0) {
        setBarcodeMsg('')
        setAmount({ mode: 'new', meal, source: foodSource(rows[0]) })
        return
      }
    }
    setBarcodeMsg(`JAN ${code} は未登録です。メニューの食品DBから登録するか、AIボタンからシロに写真で登録してもらえます。`)
  }

  async function copyAiText() {
    try {
      await navigator.clipboard.writeText('この食品をデータベースに追加して')
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {}
  }

  if (!ready) return <div className="min-h-screen bg-white" />

  return (
    <div className="min-h-screen bg-white text-slate-800 pb-24">
      {/* ヘッダー */}
      <div className="relative flex items-center justify-center py-3 border-b border-black/5">
        <span className="font-extrabold">食事を記録</span>
        <button onClick={goBack} className="absolute right-3 top-1/2 -translate-y-1/2 text-2xl text-slate-500 px-2" aria-label="閉じる">×</button>
      </div>

      {/* 日付＋食事区分バー */}
      <div className="flex items-center gap-2 px-3 py-2.5" style={{ background: ORANGE }}>
        <button onClick={() => setDate(shiftDate(date, -1))} className="w-8 h-8 rounded-full bg-white/90 text-slate-600 font-bold shrink-0" aria-label="前の日">◀</button>
        <span className="flex-1 text-center text-white font-extrabold">{dateLabel(date)}</span>
        <button onClick={() => setDate(shiftDate(date, 1))} className="w-8 h-8 rounded-full bg-white/90 text-slate-600 font-bold shrink-0" aria-label="次の日">▶</button>
        <select
          value={meal}
          onChange={(e) => setMeal(e.target.value)}
          className="bg-white rounded-full px-3 py-1.5 font-bold text-base shrink-0"
          aria-label="食事区分"
        >
          {MEALS.map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
        </select>
      </div>

      {/* 検索＋バーコード＋AI */}
      <div className="flex items-center gap-2 px-3 py-2.5 border-b border-black/5">
        <div className="flex-1 flex items-center gap-1.5 bg-[#f2f2f7] rounded-full px-3 py-2">
          <span className="text-slate-400">🔍</span>
          <input
            className="flex-1 bg-transparent outline-none text-base min-w-0"
            placeholder="検索"
            value={fq}
            onChange={(e) => setFq(e.target.value)}
          />
          {fq && (
            <button onClick={() => setFq('')} className="text-slate-400 font-bold px-1" aria-label="検索をクリア">×</button>
          )}
        </div>
        <button onClick={() => setShowScanner(true)} className="p-1 shrink-0" aria-label="バーコードを読み取る">
          <BarcodeIcon />
        </button>
        <button
          onClick={() => setShowAi(true)}
          className="w-10 h-10 rounded-full bg-slate-800 text-white text-[12px] font-extrabold shrink-0"
          aria-label="AI（シロ）に頼む"
        >
          AI
        </button>
      </div>

      {barcodeMsg && (
        <div className="mx-3 mt-2 bg-[#fff7e8] border border-[#ff9500]/40 text-sm rounded-2xl px-3 py-2 flex gap-2">
          <span className="flex-1">{barcodeMsg}</span>
          <button onClick={() => setBarcodeMsg('')} className="text-slate-400 font-bold" aria-label="閉じる">×</button>
        </div>
      )}

      {/* タブ */}
      <div className="flex border-b border-black/10">
        {[
          ['history', '履歴'],
          ['search', '検索'],
        ].map(([t, label]) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`flex-1 py-2.5 font-bold relative ${tab === t ? '' : 'text-slate-400'}`}
          >
            {label}
            {tab === t && <span className="absolute left-0 right-0 bottom-0 h-[3px]" style={{ background: ORANGE }} />}
          </button>
        ))}
      </div>

      {/* 履歴タブ */}
      {tab === 'history' && (
        <ul className="divide-y">
          {historyItems.map((h) => (
            <li key={h.id} className="px-3 py-2.5 flex items-center gap-2">
              <Thumb foodId={h.food_id} hasImage={h.has_image} />
              <button className="flex-1 min-w-0 text-left" onClick={() => setAmount({ mode: 'new', meal, source: itemSource(h), initItem: h })}>
                <span className="block text-xs text-slate-400 truncate">{h.brand || ''}</span>
                <span className="block font-bold truncate">{h.name}</span>
                <span className="block text-xs text-slate-400">
                  {h.date ? `前回 ${Number(h.date.slice(5, 7))}/${Number(h.date.slice(8, 10))} ・ ` : ''}
                  {h.grams != null ? `${round1(h.grams)}g` : ''}
                  {itemPercent(h) != null ? `（${itemPercent(h)}%）` : ''}
                </span>
              </button>
              <span className="text-sm font-bold whitespace-nowrap">{Math.round(h.calories)}kcal</span>
              <button
                onClick={() => quickAddHistory(h)}
                className="w-9 h-9 rounded-full border-2 font-bold text-lg leading-none shrink-0"
                style={{ borderColor: ORANGE, color: ORANGE }}
                aria-label="同じ量で追加"
              >
                ＋
              </button>
            </li>
          ))}
          {historyItems.length === 0 && (
            <li className="py-10 text-center text-slate-400 text-sm px-6">履歴がありません。検索タブから追加すると、ここに履歴が残ります。</li>
          )}
        </ul>
      )}

      {/* 検索タブ */}
      {tab === 'search' && (
        <ul className="divide-y">
          {fresults.map((food) => (
            <li key={food.id} className="px-3 py-2.5 flex items-center gap-2">
              <Thumb foodId={food.id} hasImage={food.has_image} />
              <button className="flex-1 min-w-0 text-left" onClick={() => setAmount({ mode: 'new', meal, source: foodSource(food) })}>
                <span className="block text-xs text-slate-400 truncate">{food.brand || ''}</span>
                <span className="block font-bold truncate">{food.name}</span>
                <span className="block text-xs text-slate-400">
                  {food.basis === 'package' ? `1袋・1個${food.amount_g ? ` ${food.amount_g}g` : ''}` : '100g'}あたり ・ P{food.protein} F{food.fat} C{food.carbs}
                </span>
              </button>
              <span className="text-sm font-bold whitespace-nowrap">{food.calories}kcal</span>
              <button
                onClick={() => quickAddFood(food)}
                className="w-9 h-9 rounded-full border-2 font-bold text-lg leading-none shrink-0"
                style={{ borderColor: ORANGE, color: ORANGE }}
                aria-label="基準量で追加"
              >
                ＋
              </button>
            </li>
          ))}
          {!fq && (
            <li className="py-10 text-center text-slate-400 text-sm px-6">上の検索欄に食品名を入れると、食品DB（成分表の基本食材1,600件＋登録済み食品）から探せます。</li>
          )}
          {fq && searched && fresults.length === 0 && (
            <li className="py-10 text-center text-slate-400 text-sm px-6">見つかりませんでした。メニューの食品DBから登録するか、AIボタンからシロに写真で登録してもらえます。</li>
          )}
        </ul>
      )}

      {/* 完了バー */}
      <div className="fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur border-t border-black/10 px-4 py-3">
        <button onClick={goBack} className="w-full max-w-md mx-auto block text-white font-bold rounded-2xl py-3" style={{ background: ORANGE }}>
          完了（{meal}に記録）
        </button>
      </div>

      {/* 追加しましたトースト */}
      {toast && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-24 z-50 bg-slate-800 text-white text-sm font-bold rounded-full px-4 py-2 shadow-lg">
          {toast}
        </div>
      )}

      {/* 量指定シート */}
      {amount && (
        <AmountSheet
          key={`new-${amount.source.name}`}
          target={amount}
          onClose={() => setAmount(null)}
          onSaved={() => {
            setAmount(null)
            showToast('追加しました')
            loadHistory()
          }}
          date={date}
        />
      )}

      {showScanner && <BarcodeScanner onScan={handleScan} onClose={() => setShowScanner(false)} />}

      {/* AI（シロに頼む）シート */}
      {showAi && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center" onClick={() => setShowAi(false)}>
          <div className="bg-white w-full sm:max-w-md rounded-t-[22px] sm:rounded-[22px] p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-2">
              <span className="font-extrabold">AI（シロ）に写真で登録してもらう</span>
              <button onClick={() => setShowAi(false)} className="text-slate-400 font-bold text-xl px-2" aria-label="閉じる">×</button>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              アプリからシロへ直接つなぐ仕組みはないので、Museアプリ経由になります。
              食品のパッケージや栄養成分表示の写真をシロに送ると、読み取って食品DBに登録します（ピルクルの時と同じ流れ）。
              登録後はバーコードや検索でそのまま使えます。
            </p>
            <button onClick={copyAiText} className="w-full mt-3 border border-black/10 font-bold rounded-2xl py-2.5 text-sm">
              {copied ? 'コピーしました ✓' : '頼み文をコピー（「この食品をデータベースに追加して」）'}
            </button>
            <a
              href="https://muse.ai"
              className="block w-full mt-2 text-center text-white font-bold rounded-2xl py-3"
              style={{ background: ORANGE }}
            >
              Museアプリを開く
            </a>
          </div>
        </div>
      )}
    </div>
  )
}
