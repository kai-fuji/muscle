import { useEffect, useMemo, useState } from 'react'
import Layout from '../components/Layout'
import BackToBrowse from '../components/BackToBrowse'
import { api } from '../lib/client'
import { getTheme, loadThemeId } from '../lib/themes'

// トレーニングまとめ（SNS投稿用のシェアカード＋記録確認用の詳細）
// シェアカードの進歩バッジは「総回数の増加」「最大重量の更新」「自己ベスト更新！」の3種のみ。
// ボリュームの増加表示は付けない（ユーザー決定）。

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']

function sessionStats(session) {
  const sets = Array.isArray(session.sets) ? session.sets : []
  return {
    setsCount: sets.length,
    totalReps: sets.reduce((s, x) => s + (x.reps || 0), 0),
    maxWeight: sets.length ? Math.max(...sets.map((x) => x.weight || 0)) : 0,
  }
}

function setsLine(session) {
  const sets = Array.isArray(session.sets) ? session.sets : []
  if (sets.length === 0) return ''
  const weights = sets.map((s) => s.weight || 0)
  if (weights.every((w) => w === weights[0])) {
    return `${weights[0]}kg × ${sets.map((s) => s.reps || 0).join('・')}`
  }
  return sets.map((s) => `${s.weight || 0}kg×${s.reps || 0}`).join('・')
}

// そのセッションの進歩バッジを計算する（prev: 前回セッション, allPrevMax: 過去全セッションの最大重量）
function progressBadges(session, prev, allPrevMax) {
  const cur = sessionStats(session)
  const badges = []
  if (prev) {
    const p = sessionStats(prev)
    if (allPrevMax != null && cur.maxWeight > allPrevMax) {
      badges.push({ kind: 'pb', text: `自己ベスト更新！ ${cur.maxWeight}kg` })
    } else if (cur.maxWeight > p.maxWeight) {
      badges.push({ kind: 'max', text: `最大重量 ${p.maxWeight}→${cur.maxWeight}kg` })
    }
    if (cur.totalReps > p.totalReps) {
      badges.push({ kind: 'reps', text: `総回数 +${cur.totalReps - p.totalReps}回` })
    }
  }
  return { cur, badges }
}

export default function TrainingSummary() {
  const [sessions, setSessions] = useState(null)
  const [dayIdx, setDayIdx] = useState(0)
  const [theme, setTheme] = useState(() => getTheme('01'))

  useEffect(() => {
    setTheme(getTheme(loadThemeId()))
    const onChange = () => setTheme(getTheme(loadThemeId()))
    window.addEventListener('mv3-theme-change', onChange)
    return () => window.removeEventListener('mv3-theme-change', onChange)
  }, [])

  useEffect(() => {
    ;(async () => {
      const res = await api('/api/training')
      if (!res.ok) return
      const rows = await res.json()
      // APIは新しい順。計算用に古い順へ並べ替える
      setSessions([...rows].sort((a, b) => (a.datetime < b.datetime ? -1 : 1)))
    })()
  }, [])

  const model = useMemo(() => {
    if (!sessions) return null
    // 日付ごとにまとめる（古い順）
    const byDay = new Map()
    for (const s of sessions) {
      if (!byDay.has(s.date)) byDay.set(s.date, [])
      byDay.get(s.date).push(s)
    }
    const days = [...byDay.entries()].map(([date, list]) => ({ date, list }))
    // 種目ごとの履歴（古い順）
    const byExercise = new Map()
    for (const s of sessions) {
      if (!byExercise.has(s.exercise)) byExercise.set(s.exercise, [])
      byExercise.get(s.exercise).push(s)
    }
    const totalSetsAll = sessions.reduce((sum, s) => sum + sessionStats(s).setsCount, 0)
    return { days, byExercise, totalSetsAll, totalRecords: sessions.length }
  }, [sessions])

  if (!model || model.days.length === 0) {
    return (
      <Layout>
      <BackToBrowse />
        <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-6 text-center text-slate-400">
          トレーニング記録がありません
        </div>
      </Layout>
    )
  }

  // dayIdx は「最新日から何日分か前か」。0=最新日
  const dayPos = model.days.length - 1 - Math.min(dayIdx, model.days.length - 1)
  const day = model.days[dayPos]
  const dayDate = new Date(`${day.date}T00:00:00`)
  const dateLabel = `${day.date.slice(0, 4)}.${day.date.slice(5, 7)}.${day.date.slice(8, 10)}（${WEEKDAYS[dayDate.getDay()]}）`

  const dayEntries = day.list.map((session) => {
    const history = model.byExercise.get(session.exercise) || []
    const idx = history.indexOf(session)
    const prev = idx > 0 ? history[idx - 1] : null
    const allPrevMax =
      idx > 0 ? Math.max(...history.slice(0, idx).map((s) => sessionStats(s).maxWeight)) : null
    const { cur, badges } = progressBadges(session, prev, allPrevMax)
    return { session, prev, cur, badges }
  })
  const dayTotalSets = dayEntries.reduce((s, e) => s + e.cur.setsCount, 0)
  const dayTotalReps = dayEntries.reduce((s, e) => s + e.cur.totalReps, 0)

  const badgeCls = (kind) =>
    kind === 'pb'
      ? 'bg-black text-[#ffd60a]'
      : 'bg-white/70 text-[#1c1c1e] border border-black/10'

  return (
    <Layout>
      <BackToBrowse />
      {/* 日付ナビ */}
      <div className="flex items-center justify-between mb-3">
        <button
          onClick={() => setDayIdx((v) => Math.min(v + 1, model.days.length - 1))}
          disabled={dayPos <= 0}
          className="bg-white rounded-full shadow-sm border border-black/5 w-9 h-9 font-bold disabled:opacity-30"
          aria-label="前のトレーニング日"
        >
          ‹
        </button>
        <div className="text-sm font-bold text-slate-600">{dateLabel}</div>
        <button
          onClick={() => setDayIdx((v) => Math.max(v - 1, 0))}
          disabled={dayIdx <= 0}
          className="bg-white rounded-full shadow-sm border border-black/5 w-9 h-9 font-bold disabled:opacity-30"
          aria-label="次のトレーニング日"
        >
          ›
        </button>
      </div>

      {/* SNS用シェアカード（背景は現在の背景テーマ） */}
      <div
        className="rounded-[22px] shadow-sm p-5 mb-4 text-[#1c1c1e]"
        style={{ background: theme.css }}
      >
        <div className="text-[10px] font-bold tracking-widest text-black/50">WORKOUT SUMMARY</div>
        <div className="text-lg font-extrabold mt-0.5 mb-3">{dateLabel}</div>
        <div className="space-y-4">
          {dayEntries.map(({ session, cur, badges }) => (
            <div key={session.datetime}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-base font-extrabold">{session.exercise}</span>
                {badges.map((b) => (
                  <span key={b.kind} className={`text-[11px] font-bold rounded-full px-2 py-0.5 ${badgeCls(b.kind)}`}>
                    {b.text}
                  </span>
                ))}
              </div>
              <div className="text-sm font-semibold text-black/70 mt-0.5">
                {setsLine(session)}
                <span className="text-black/45">（{cur.setsCount}セット）</span>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-4 pt-3 border-t border-black/10 text-sm font-bold">
          合計 {dayTotalSets}セット ・ 総{dayTotalReps}回
        </div>
      </div>

      {/* 記録確認用の詳細 */}
      <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4">
        <span className="ribbon text-sm mb-3">この日の詳細</span>
        <div className="space-y-4">
          {dayEntries.map(({ session, prev, cur, badges }) => {
            const prevStats = prev ? sessionStats(prev) : null
            return (
              <div key={session.datetime}>
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-extrabold">{session.exercise}</span>
                  {badges.map((b) => (
                    <span
                      key={b.kind}
                      className={`text-[11px] font-bold rounded-full px-2 py-0.5 ${
                        b.kind === 'pb' ? 'bg-black text-[#ffd60a]' : 'bg-[#34c759]/15 text-[#248a3d]'
                      }`}
                    >
                      {b.text}
                    </span>
                  ))}
                </div>
                <ul className="mt-1 text-sm text-slate-600">
                  {(session.sets || []).map((s, i) => (
                    <li key={i} className="flex justify-between border-b border-black/5 py-1">
                      <span>{i + 1}セット目</span>
                      <span className="font-semibold">{s.weight || 0}kg × {s.reps || 0}回</span>
                    </li>
                  ))}
                </ul>
                <div className="text-xs text-slate-400 mt-1">
                  合計 {cur.setsCount}セット ・ 総{cur.totalReps}回 ・ 最大 {cur.maxWeight}kg
                  {prevStats && (
                    <>
                      {' '}（前回：総{prevStats.totalReps}回 ・ 最大 {prevStats.maxWeight}kg）
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-3 text-center">
          <div className="text-xs text-slate-400 font-bold">トレーニング日数</div>
          <div className="text-xl font-extrabold">{model.days.length}日</div>
        </div>
        <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-3 text-center">
          <div className="text-xs text-slate-400 font-bold">記録数</div>
          <div className="text-xl font-extrabold">{model.totalRecords}件</div>
        </div>
        <div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-3 text-center">
          <div className="text-xs text-slate-400 font-bold">累計セット</div>
          <div className="text-xl font-extrabold">{model.totalSetsAll}</div>
        </div>
      </div>
      <p className="text-xs text-slate-400 mt-3">上のカードはスクリーンショットを撮ってSNSに貼る想定のまとめです。</p>
    </Layout>
  )
}
