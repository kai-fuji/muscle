import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
} from 'chart.js'
import { Line } from 'react-chartjs-2'
import Layout from '../components/Layout'
import TimerWidget from '../components/TimerWidget'
import { api, todayStr } from '../lib/client'
import { getCachedMonthData, getAllCachedData, cacheMonthData } from '../lib/cacheManager'

// トレーニング画面（v1の全機能を移植）
// - 記録フォーム: 複数種目、セットごと（重量・回数・ネガティブ秒数）、種目ごとインターバル
// - 前回履歴の表示とコピー、既存記録の編集・削除
// - カレンダー / グラフ（種目別の最大重量・総回数、Chart.js 2軸） / リスト の3ビュー
// - データ読み込みは v1 と同じ IndexedDB 月次キャッシュ方式（lib/cacheManager）
// APIはセッション単位（{date, datetime, exercise, sets:[{weight,reps,negative}], interval_seconds}）

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend)

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']
const INTERVAL_OPTIONS = [0, 30, 45, 60, 90, 120, 180]
const GREEN = '#34c759'

function ymd(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function monthKeyOf(dateStr) {
  return String(dateStr).slice(0, 7)
}

function formatCached(items) {
  return items.map((item) => ({
    ...item,
    date: item.datetime ? item.datetime.split('T')[0] : item.date,
    sets: item.sets || [],
  }))
}

// 保存・編集・削除後に該当月のキャッシュを消す（古いセッションが残らないように）
async function invalidateMonthCache(monthKey) {
  try {
    const { openDB } = await import('idb')
    const db = await openDB('muscle-cache-db', 1)
    if (!db.objectStoreNames.contains('training_cache')) return
    const tx = db.transaction('training_cache', 'readwrite')
    const index = tx.store.index('by-month')
    const keys = await index.getAllKeys(monthKey)
    for (const key of keys) {
      await tx.store.delete(key)
    }
    await tx.done
  } catch (e) {
    console.log('[Training Cache] Invalidate failed:', e)
  }
}

function emptyExercise() {
  return { exercise: '', sets: [{ weight: '', reps: '', negative: 3 }], interval_seconds: 60, previousHistory: null }
}

function ProgressChart({ history }) {
  if (!history || history.length === 0) {
    return <p className="text-sm text-slate-400 py-6 text-center">データがありません</p>
  }
  const data = {
    labels: history.map((d) => d.date.slice(5).replace('-', '/')),
    datasets: [
      {
        label: '最大重量',
        data: history.map((d) => d.maxWeight),
        borderColor: GREEN,
        backgroundColor: GREEN,
        borderWidth: 2.5,
        pointRadius: 3,
        tension: 0.2,
        yAxisID: 'y',
      },
      {
        label: '総回数',
        data: history.map((d) => d.totalReps),
        borderColor: '#ff9500',
        backgroundColor: '#ff9500',
        borderWidth: 2.5,
        pointRadius: 3,
        tension: 0.2,
        yAxisID: 'y1',
      },
    ],
  }
  const options = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
      tooltip: {
        callbacks: {
          label: (ctx) => (ctx.dataset.yAxisID === 'y' ? `最大重量: ${ctx.parsed.y}kg` : `総回数: ${ctx.parsed.y}回`),
        },
      },
    },
    scales: {
      x: {
        ticks: { maxTicksLimit: 6, font: { size: 10 } },
        grid: { display: false },
      },
      y: {
        type: 'linear',
        position: 'left',
        title: { display: true, text: '最大重量（kg）', font: { size: 11 }, color: GREEN },
        ticks: { font: { size: 10 } },
        grid: { color: 'rgba(0,0,0,0.05)' },
      },
      y1: {
        type: 'linear',
        position: 'right',
        title: { display: true, text: '総回数（回）', font: { size: 11 }, color: '#ff9500' },
        ticks: { font: { size: 10 } },
        grid: { drawOnChartArea: false },
      },
    },
  }
  return (
    <div>
      <div className="h-56">
        <Line data={data} options={options} />
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-black/5 text-slate-400 text-left">
              <th className="py-1.5 pr-2 font-semibold">日付</th>
              <th className="py-1.5 pr-2 font-semibold">最大重量</th>
              <th className="py-1.5 pr-2 font-semibold">総回数</th>
              <th className="py-1.5 font-semibold">セット数</th>
            </tr>
          </thead>
          <tbody>
            {history.map((d, i) => (
              <tr key={i} className="border-b border-black/5">
                <td className="py-1.5 pr-2">{d.date}</td>
                <td className="py-1.5 pr-2 font-bold" style={{ color: GREEN }}>{d.maxWeight} kg</td>
                <td className="py-1.5 pr-2 font-bold text-[#ff9500]">{d.totalReps} 回</td>
                <td className="py-1.5">{d.sets}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export default function Training() {
  const [sessions, setSessions] = useState([])
  const [historySessions, setHistorySessions] = useState([]) // 前回履歴検索用（全期間）
  const [exercises, setExercises] = useState([])
  const [view, setView] = useState('calendar')
  const [currentMonth, setCurrentMonth] = useState(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const [selectedDate, setSelectedDate] = useState(null)
  const [selectedExercise, setSelectedExercise] = useState(null)

  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState(null) // {datetime, exercise}
  const [formDate, setFormDate] = useState(todayStr())
  const [formExercises, setFormExercises] = useState([emptyExercise()])
  const [message, setMessage] = useState('')

  // v1と同じ方針のデータ読み込み:
  // カレンダービューは月単位キャッシュ、グラフ/リストは全月キャッシュ統合 → 無ければAPI取得してキャッシュ保存
  const loadData = useCallback(
    async (forceRefresh = false) => {
      try {
        if (view === 'calendar') {
          const year = currentMonth.getFullYear()
          const month = currentMonth.getMonth() + 1
          const cacheKey = `${year}-${String(month).padStart(2, '0')}`
          if (!forceRefresh) {
            try {
              const cachedData = await getCachedMonthData('training', cacheKey)
              if (cachedData && cachedData.length > 0) {
                setSessions(formatCached(cachedData))
                return
              }
            } catch (e) {
              console.log('[Training Cache] Load failed:', e)
            }
          }
          const res = await api(`/api/training?year=${year}&month=${month}`)
          if (res.ok) {
            const json = await res.json()
            setSessions(json)
            if (json.length > 0) {
              try {
                await cacheMonthData('training', cacheKey, json)
              } catch (e) {
                console.log('[Training Cache] Save failed:', e)
              }
            }
          }
        } else {
          if (!forceRefresh) {
            try {
              const cachedData = await getAllCachedData('training')
              if (cachedData && cachedData.length > 0) {
                setSessions(formatCached(cachedData))
                return
              }
            } catch (e) {
              console.log('[Training Cache] getAllCachedData failed:', e)
            }
          }
          const res = await api('/api/training')
          if (res.ok) {
            const json = await res.json()
            setSessions(json)
            if (json.length > 0) {
              try {
                await cacheMonthData('training', 'allData', json)
                const monthlyData = {}
                json.forEach((item) => {
                  const mk = monthKeyOf(item.date)
                  if (!monthlyData[mk]) monthlyData[mk] = []
                  monthlyData[mk].push(item)
                })
                for (const [mk, monthData] of Object.entries(monthlyData)) {
                  await cacheMonthData('training', mk, monthData)
                }
              } catch (e) {
                console.log('[Training Cache] Save failed:', e)
              }
            }
          }
        }
      } catch (error) {
        console.error('[Training] Error fetching data:', error)
      }
    },
    [view, currentMonth]
  )

  useEffect(() => {
    loadData()
  }, [loadData])

  // 前回履歴は月をまたいでも引けるよう、全期間分を別に保持する
  // （カレンダー表示用の sessions は当月分だけなので、月初は前月分が見つからない）
  const loadHistory = useCallback(async (forceRefresh = false) => {
    try {
      if (!forceRefresh) {
        try {
          const cachedData = await getAllCachedData('training')
          if (cachedData && cachedData.length > 0) {
            setHistorySessions(formatCached(cachedData))
            return
          }
        } catch (e) {
          console.log('[Training Cache] history load failed:', e)
        }
      }
      const res = await api('/api/training')
      if (res.ok) {
        const json = await res.json()
        setHistorySessions(json)
        if (json.length > 0) {
          try {
            await cacheMonthData('training', 'allData', json)
            const monthlyData = {}
            json.forEach((item) => {
              const mk = monthKeyOf(item.date)
              if (!monthlyData[mk]) monthlyData[mk] = []
              monthlyData[mk].push(item)
            })
            for (const [mk, monthData] of Object.entries(monthlyData)) {
              await cacheMonthData('training', mk, monthData)
            }
          } catch (e) {
            console.log('[Training Cache] history save failed:', e)
          }
        }
      }
    } catch (error) {
      console.error('[Training] history fetch error:', error)
    }
  }, [])

  useEffect(() => {
    loadHistory()
  }, [loadHistory])

  useEffect(() => {
    ;(async () => {
      const ex = await api('/api/exercises')
      if (ex.ok) setExercises(await ex.json())
    })()
  }, [])

  // 変更のあった月のキャッシュを消してから最新を読み直す
  const refreshAfterMutation = useCallback(
    async (dates) => {
      const months = new Set(dates.filter(Boolean).map((d) => monthKeyOf(d)))
      for (const mk of months) {
        await invalidateMonthCache(mk)
      }
      await invalidateMonthCache('allData')
      await loadData(true)
      await loadHistory(true)
    },
    [loadData, loadHistory]
  )

  const sorted = useMemo(
    () => [...sessions].sort((a, b) => (a.datetime < b.datetime ? 1 : -1)),
    [sessions]
  )

  const workoutsForDate = useCallback(
    (dateStr) => sorted.filter((s) => s.date === dateStr),
    [sorted]
  )

  const historySorted = useMemo(() => {
    const map = new Map()
    ;[...historySessions, ...sessions].forEach((s) => {
      map.set(`${s.datetime}|${s.exercise}`, s)
    })
    return [...map.values()].sort((a, b) => (a.datetime < b.datetime ? 1 : -1))
  }, [historySessions, sessions])

  const previousHistoryFor = useCallback(
    (exerciseName, excludeDatetime) => {
      const list = historySorted.filter((s) => s.exercise === exerciseName && s.datetime !== excludeDatetime)
      return list[0] || null
    },
    [historySorted]
  )

  // 履歴の読み込みが終わったタイミングで、フォーム表示中の前回記録も追随させる
  // （種目を選んだ瞬間に履歴がまだ来ていないと、前回が null のまま固定されてしまうため）
  useEffect(() => {
    setFormExercises((prev) =>
      prev.map((fe) =>
        fe.exercise ? { ...fe, previousHistory: previousHistoryFor(fe.exercise, editing?.datetime) } : fe
      )
    )
  }, [previousHistoryFor, editing])

  // ---------- フォーム操作 ----------
  const updateExercise = (idx, field, value) => {
    setFormExercises((prev) => {
      const next = [...prev]
      next[idx] = { ...next[idx], [field]: value }
      if (field === 'exercise' && value) {
        next[idx].previousHistory = previousHistoryFor(value, editing?.datetime)
      }
      return next
    })
  }
  const updateSet = (eIdx, sIdx, field, value) => {
    setFormExercises((prev) => {
      const next = [...prev]
      const sets = [...next[eIdx].sets]
      sets[sIdx] = { ...sets[sIdx], [field]: value }
      next[eIdx] = { ...next[eIdx], sets }
      return next
    })
  }
  const addSet = (eIdx) => {
    setFormExercises((prev) => {
      const next = [...prev]
      const sets = next[eIdx].sets
      const last = sets[sets.length - 1]
      next[eIdx] = {
        ...next[eIdx],
        sets: [...sets, { weight: last?.weight ?? '', reps: '', negative: last?.negative ?? 3 }],
      }
      return next
    })
  }
  const removeSet = (eIdx, sIdx) => {
    setFormExercises((prev) => {
      const next = [...prev]
      next[eIdx] = { ...next[eIdx], sets: next[eIdx].sets.filter((_, i) => i !== sIdx) }
      return next
    })
  }
  const addExerciseRow = () => setFormExercises((prev) => [...prev, emptyExercise()])
  const removeExerciseRow = (idx) => setFormExercises((prev) => prev.filter((_, i) => i !== idx))

  const copyPrevious = (eIdx) => {
    setFormExercises((prev) => {
      const next = [...prev]
      const hist = next[eIdx].previousHistory
      if (!hist) return prev
      next[eIdx] = {
        ...next[eIdx],
        sets: hist.sets.map((s) => ({
          weight: String(s.weight),
          reps: String(s.reps),
          negative: s.negative ?? 3,
        })),
        interval_seconds: hist.interval_seconds ?? 60,
      }
      return next
    })
  }

  const openNewForm = (dateStr) => {
    setEditing(null)
    setFormDate(dateStr || todayStr())
    setFormExercises([emptyExercise()])
    setMessage('')
    setShowForm(true)
  }

  const openEditForm = (session) => {
    setEditing({ datetime: session.datetime, exercise: session.exercise })
    setFormDate(session.date)
    setFormExercises([
      {
        exercise: session.exercise,
        sets: session.sets.map((s) => ({
          weight: String(s.weight),
          reps: String(s.reps),
          negative: s.negative ?? 3,
        })),
        interval_seconds: session.interval_seconds ?? 60,
        previousHistory: previousHistoryFor(session.exercise, session.datetime),
      },
    ])
    setMessage('')
    setShowForm(true)
  }

  async function submit(e) {
    e.preventDefault()
    setMessage('')
    const now = new Date()
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`
    try {
      for (const ex of formExercises) {
        if (!ex.exercise) continue
        const payload = {
          date: formDate,
          datetime: editing ? editing.datetime : `${formDate}T${time}`,
          exercise: ex.exercise,
          sets: ex.sets.map((s) => ({
            weight: parseFloat(s.weight) || 0,
            reps: parseInt(s.reps, 10) || 0,
            negative: parseInt(s.negative, 10) || 3,
          })),
          interval_seconds: parseInt(ex.interval_seconds, 10) || 0,
        }
        const res = await api('/api/training', {
          method: editing ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(editing ? { ...payload, old_datetime: editing.datetime } : payload),
        })
        if (!res.ok) {
          const data = await res.json().catch(() => ({}))
          setMessage(data.error || '保存に失敗しました')
          return
        }
      }
      const affected = [formDate]
      if (editing) affected.push(editing.datetime.split('T')[0])
      setShowForm(false)
      setEditing(null)
      await refreshAfterMutation(affected)
    } catch {
      setMessage('保存中にエラーが発生しました')
    }
  }

  async function handleDelete(session) {
    if (!confirm(`${session.date} の ${session.exercise} を削除しますか？`)) return
    const res = await api(
      `/api/training?datetime=${encodeURIComponent(session.datetime)}&exercise=${encodeURIComponent(session.exercise)}`,
      { method: 'DELETE' }
    )
    if (res.ok) {
      if (editing?.datetime === session.datetime) {
        setEditing(null)
        setShowForm(false)
      }
      await refreshAfterMutation([session.date])
    } else {
      setMessage('削除に失敗しました')
    }
  }

  // ---------- カレンダー ----------
  const year = currentMonth.getFullYear()
  const month = currentMonth.getMonth()
  const firstDay = new Date(year, month, 1)
  const padding = firstDay.getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const today = todayStr()

  const exerciseNames = useMemo(() => [...new Set(sessions.map((s) => s.exercise))], [sessions])
  const graphHistory = useMemo(() => {
    if (!selectedExercise) return []
    return sessions
      .filter((s) => s.exercise === selectedExercise)
      .sort((a, b) => (a.datetime < b.datetime ? -1 : 1))
      .map((s) => ({
        date: s.date,
        maxWeight: Math.max(...s.sets.map((x) => x.weight || 0)),
        totalReps: s.sets.reduce((sum, x) => sum + (x.reps || 0), 0),
        sets: s.sets.length,
      }))
  }, [sessions, selectedExercise])

  const inputCls = 'w-full border border-black/10 rounded-xl px-3 py-2 bg-white'
  const cardCls = 'bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4'

  return (
    <Layout>
      <div className="flex items-center justify-between mb-3">
        <span className="ribbon">トレーニング</span>
        <button
          onClick={() => (showForm ? setShowForm(false) : openNewForm())}
          className="bg-sleep-green text-white font-bold rounded-full px-4 py-1.5 text-sm"
        >
          {showForm ? 'キャンセル' : '＋ 記録する'}
        </button>
      </div>

      {/* ビュー切り替え */}
      <div className="flex bg-black/5 rounded-full p-1 mb-4">
        {[
          ['calendar', 'カレンダー'],
          ['graph', 'グラフ'],
          ['list', 'リスト'],
        ].map(([v, label]) => (
          <button
            key={v}
            onClick={() => setView(v)}
            className={`flex-1 rounded-full py-1.5 text-sm font-bold ${view === v ? 'bg-white shadow-sm' : 'text-slate-500'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 記録フォーム */}
      {showForm && (
        <form onSubmit={submit} className={cardCls}>
          <span className="ribbon text-sm mb-3">{editing ? 'トレーニングを編集' : 'トレーニングを記録'}</span>
          <label className="block text-sm font-bold text-slate-500 mb-1">日付</label>
          <input type="date" value={formDate} onChange={(e) => setFormDate(e.target.value)} required className={`${inputCls} mb-4`} />

          {formExercises.map((ex, eIdx) => (
            <div key={eIdx} className="border border-black/10 rounded-2xl p-3 mb-3">
              <div className="flex items-center justify-between mb-2">
                <span className="font-bold">種目 {eIdx + 1}</span>
                {formExercises.length > 1 && (
                  <button type="button" onClick={() => removeExerciseRow(eIdx)} className="text-sm text-[#ff453a] font-bold">削除</button>
                )}
              </div>
              <select
                value={ex.exercise}
                onChange={(e) => updateExercise(eIdx, 'exercise', e.target.value)}
                required
                className={`${inputCls} mb-3`}
              >
                <option value="">選択してください</option>
                {exercises.map((x) => (
                  <option key={x.name} value={x.name}>{x.name}</option>
                ))}
              </select>

              {ex.previousHistory && (
                <div className="bg-sleep-green/5 border border-sleep-green/30 rounded-xl p-3 mb-3">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-sm font-bold text-sleep-greendeep">前回の記録</span>
                    <button type="button" onClick={() => copyPrevious(eIdx)} className="text-xs bg-sleep-green text-white font-bold rounded-lg px-2.5 py-1">コピー</button>
                  </div>
                  <div className="text-xs text-slate-500">
                    <div>{ex.previousHistory.date}</div>
                    <div>
                      {ex.previousHistory.sets.map((s, i) => (
                        <span key={i} className="inline-block mr-2">
                          {i + 1}: {s.weight}kg × {s.reps}回（ネガ{s.negative ?? 3}秒）
                        </span>
                      ))}
                    </div>
                    <div>インターバル: {ex.previousHistory.interval_seconds === 0 ? 'なし' : `${ex.previousHistory.interval_seconds}秒`}</div>
                  </div>
                </div>
              )}

              <label className="block text-sm font-bold text-slate-500 mb-1">セット</label>
              {ex.sets.map((set, sIdx) => (
                <div key={sIdx} className="bg-[#f2f2f7] rounded-xl p-2.5 mb-2">
                  <div className="grid grid-cols-3 gap-2">
                    <input type="number" step="0.5" placeholder="重量(kg)" value={set.weight} onChange={(e) => updateSet(eIdx, sIdx, 'weight', e.target.value)} required className={inputCls} />
                    <input type="number" placeholder="回数" value={set.reps} onChange={(e) => updateSet(eIdx, sIdx, 'reps', e.target.value)} required className={inputCls} />
                    <input type="number" placeholder="ネガ(秒)" value={set.negative} onChange={(e) => updateSet(eIdx, sIdx, 'negative', e.target.value)} required className={inputCls} />
                  </div>
                  {ex.sets.length > 1 && (
                    <button type="button" onClick={() => removeSet(eIdx, sIdx)} className="w-full mt-2 text-sm text-[#ff453a] font-bold border border-[#ff453a]/40 rounded-xl py-1.5">このセットを削除</button>
                  )}
                </div>
              ))}
              <button type="button" onClick={() => addSet(eIdx)} className="w-full text-sm text-sleep-greendeep font-bold border border-sleep-green/60 rounded-xl py-2 mb-3">＋ セットを追加</button>

              <label className="block text-sm font-bold text-slate-500 mb-1">インターバル</label>
              <select value={ex.interval_seconds} onChange={(e) => updateExercise(eIdx, 'interval_seconds', e.target.value)} className={inputCls}>
                {INTERVAL_OPTIONS.map((s) => (
                  <option key={s} value={s}>{s === 0 ? 'なし' : `${s}秒`}</option>
                ))}
              </select>
            </div>
          ))}

          {!editing && (
            <button type="button" onClick={addExerciseRow} className="w-full text-sm text-sleep-greendeep font-bold border border-sleep-green/60 rounded-xl py-2 mb-3">＋ 種目を追加</button>
          )}
          <button type="submit" className="w-full bg-sleep-green text-white font-bold rounded-2xl py-2.5">
            {editing ? '更新する' : '保存する'}
          </button>
          {message && <p className="text-sm text-[#ff453a] mt-2">{message}</p>}
        </form>
      )}

      {/* カレンダービュー */}
      {view === 'calendar' && (
        <>
          <div className={cardCls}>
            <div className="flex justify-between items-center mb-3">
              <button onClick={() => setCurrentMonth(new Date(year, month - 1, 1))} className="text-sleep-greendeep font-bold text-xl px-2">‹</button>
              <span className="font-extrabold">{year}年{month + 1}月</span>
              <button onClick={() => setCurrentMonth(new Date(year, month + 1, 1))} className="text-sleep-greendeep font-bold text-xl px-2">›</button>
            </div>
            <div className="grid grid-cols-7 gap-1">
              {WEEKDAYS.map((d, i) => (
                <div key={d} className={`text-center text-xs font-bold py-1 ${i === 0 ? 'text-[#ff453a]' : i === 6 ? 'text-[#007aff]' : 'text-slate-400'}`}>{d}</div>
              ))}
              {Array.from({ length: padding }).map((_, i) => (
                <div key={`pad-${i}`} className="aspect-square" />
              ))}
              {Array.from({ length: daysInMonth }).map((_, i) => {
                const d = new Date(year, month, i + 1)
                const ds = ymd(d)
                const workouts = workoutsForDate(ds)
                const has = workouts.length > 0
                const isToday = ds === today
                const isSelected = ds === selectedDate
                return (
                  <button
                    key={ds}
                    onClick={() => setSelectedDate(ds)}
                    title={has ? workouts.map((w) => w.exercise).join('、') : undefined}
                    className={`aspect-square rounded-xl flex flex-col items-center justify-center text-sm ${
                      isSelected
                        ? 'bg-sleep-green text-white font-bold'
                        : isToday
                        ? 'border-2 border-sleep-green text-sleep-greendeep font-bold'
                        : has
                        ? 'bg-sleep-green/10 font-semibold'
                        : 'text-slate-500'
                    }`}
                  >
                    <span>{i + 1}</span>
                    {has && (
                      <span className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center text-[10px] font-bold ${isSelected ? 'border-white text-white' : 'border-sleep-green text-sleep-greendeep'}`}>
                        {workouts[0].exercise.charAt(0)}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          {selectedDate && (
            <div className={cardCls}>
              <span className="ribbon text-sm mb-3">{selectedDate.slice(5).replace('-', '月')}日のトレーニング</span>
              <button onClick={() => openNewForm(selectedDate)} className="w-full text-sm text-sleep-greendeep font-bold border border-sleep-green/60 rounded-xl py-2.5 mb-3">
                ＋ この日にトレーニングを追加
              </button>
              {workoutsForDate(selectedDate).length === 0 && (
                <p className="text-sm text-slate-400">この日のトレーニングはありません</p>
              )}
              <div className="space-y-3">
                {workoutsForDate(selectedDate).map((w) => (
                  <div key={w.datetime} className="bg-[#f2f2f7] rounded-2xl p-3">
                    <div className="font-bold mb-2">{w.exercise}</div>
                    <div className="grid grid-cols-3 gap-2 text-sm mb-3">
                      {w.sets.map((s, i) => (
                        <div key={i} className="bg-white rounded-xl p-2 text-center">
                          <div className="text-sleep-greendeep font-bold">{s.weight}kg × {s.reps}</div>
                          <div className="text-slate-400 text-xs">Set {i + 1}（ネガ{s.negative ?? 3}秒）</div>
                        </div>
                      ))}
                    </div>
                    <div className="text-xs text-slate-400 mb-2">インターバル: {w.interval_seconds === 0 ? 'なし' : `${w.interval_seconds}秒`}</div>
                    <div className="flex gap-2">
                      <button onClick={() => openEditForm(w)} className="flex-1 text-sm font-bold text-sleep-greendeep border border-sleep-green/60 rounded-xl py-1.5">編集</button>
                      <button onClick={() => handleDelete(w)} className="flex-1 text-sm font-bold text-[#ff453a] border border-[#ff453a]/40 rounded-xl py-1.5">削除</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* キャッシュクリアボタン（カレンダービュー時のみ表示） */}
          <div className="flex justify-end mb-4">
            <button
              onClick={() => {
                if (confirm('キャッシュをクリアしますか？')) {
                  indexedDB.deleteDatabase('muscle-cache-db')
                  alert('キャッシュをクリアしました。ページをリロードします。')
                  window.location.reload()
                }
              }}
              className="text-xs px-3 py-1.5 bg-[#ff453a]/10 text-[#ff453a] border border-[#ff453a]/40 rounded-lg font-bold"
            >
              キャッシュクリア
            </button>
          </div>
        </>
      )}

      {/* グラフビュー */}
      {view === 'graph' && (
        <>
          <div className={cardCls}>
            <span className="ribbon text-sm mb-3">種目を選択</span>
            <div className="grid grid-cols-2 gap-2">
              {exerciseNames.map((name) => (
                <button
                  key={name}
                  onClick={() => setSelectedExercise(name)}
                  className={`rounded-xl py-2.5 px-2 text-sm font-bold border ${selectedExercise === name ? 'border-sleep-green text-sleep-greendeep bg-sleep-green/5' : 'border-black/10 text-slate-500'}`}
                >
                  {name}
                </button>
              ))}
            </div>
            {exerciseNames.length === 0 && <p className="text-sm text-slate-400">記録がありません</p>}
          </div>
          {selectedExercise && (
            <div className={cardCls}>
              <span className="ribbon text-sm mb-3">{selectedExercise} の進捗</span>
              <ProgressChart history={graphHistory} />
            </div>
          )}
        </>
      )}

      {/* リストビュー */}
      {view === 'list' && (
        <div className={cardCls}>
          <span className="ribbon text-sm mb-3">トレーニング履歴</span>
          {sorted.length === 0 && <p className="text-sm text-slate-400">記録がありません</p>}
          <div className="space-y-4">
            {sorted.map((entry) => (
              <div key={entry.datetime + entry.exercise} className="border-b border-black/5 pb-3 last:border-0">
                <div className="flex justify-between items-start mb-1.5">
                  <div>
                    <div className="font-bold">{entry.exercise}</div>
                    <div className="text-sm text-slate-400">{entry.date}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400">インターバル: {entry.interval_seconds === 0 ? 'なし' : `${entry.interval_seconds}秒`}</span>
                    <button onClick={() => openEditForm(entry)} className="text-xs font-bold text-sleep-greendeep px-1.5 py-1">編集</button>
                    <button onClick={() => handleDelete(entry)} className="text-xs font-bold text-[#ff453a] px-1.5 py-1">削除</button>
                  </div>
                </div>
                <div className="space-y-0.5">
                  {entry.sets.map((s, i) => (
                    <div key={i} className="flex items-center text-sm">
                      <span className="w-20 text-slate-400">第{i + 1}セット</span>
                      <span className="font-medium">{s.weight}kg × {s.reps}回<span className="text-slate-400 ml-2">（ネガ: {s.negative ?? 3}秒）</span></span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {sessions.length === 0 && !showForm && view !== 'calendar' && (
        <div className={cardCls}>
          <p className="font-bold mb-1">まだデータがありません</p>
          <p className="text-sm text-slate-400">トレーニングを記録して進捗を追跡しましょう</p>
        </div>
      )}
      {message && view !== 'calendar' && !showForm && <p className="text-sm text-[#ff453a]">{message}</p>}

      <TimerWidget />
    </Layout>
  )
}
