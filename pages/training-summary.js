import { useEffect, useMemo, useState } from 'react'
import Layout from '../components/Layout'
import BackToBrowse from '../components/BackToBrowse'
import Cat from '../components/Cat'
import { api } from '../lib/client'
import { getTheme, loadThemeId } from '../lib/themes'

// トレーニングまとめ（SNS投稿用のシェアカード＋記録確認用の詳細）
// シェアカードの進歩バッジは「総回数の増加」「最大重量の更新」「自己ベスト更新！」の3種のみ。
// ボリュームは詳細カード側にだけ出す（シェアカードには出さない。ユーザー決定）。

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']

function sessionStats(session) {
  const sets = Array.isArray(session.sets) ? session.sets : []
  return {
    setsCount: sets.length,
    totalReps: sets.reduce((s, x) => s + (x.reps || 0), 0),
    maxWeight: sets.length ? Math.max(...sets.map((x) => x.weight || 0)) : 0,
    volume: sets.reduce((s, x) => s + (x.weight || 0) * (x.reps || 0), 0),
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

  if (!sessions) {
    return (
      <Layout>
        <BackToBrowse />
        <h1 className="text-[34px] leading-tight font-extrabold tracking-tight text-[#1c1c1e] mb-4">トレーニングまとめ</h1>
        <div className="bg-white rounded-[20px] shadow-sm border border-black/5 p-6 text-center text-slate-400">
          読み込み中…
        </div>
      </Layout>
    )
  }

  if (!model || model.days.length === 0) {
    return (
      <Layout>
        <BackToBrowse />
        <h1 className="text-[34px] leading-tight font-extrabold tracking-tight text-[#1c1c1e] mb-4">トレーニングまとめ</h1>
        <div className="bg-white rounded-[20px] shadow-sm border border-black/5 p-6 text-center text-slate-400">
          トレーニング記録がありません
        </div>
      </Layout>
    )
  }

  // dayIdx は「最新日から何日分か前か」。0=最新日
  const dayPos = model.days.length - 1 - Math.min(dayIdx, model.days.length - 1)
  const day = model.days[dayPos]
  const dayDate = new Date(`${day.date}T00:00:00`)
  const year = day.date.slice(0, 4)
  const monthDay = `${Number(day.date.slice(5, 7))}.${Number(day.date.slice(8, 10))}`
  const dow = WEEKDAYS[dayDate.getDay()]
  const dateLabel = `${year}.${day.date.slice(5, 7)}.${day.date.slice(8, 10)}（${dow}）`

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
  const dayVolume = dayEntries.reduce((s, e) => s + e.cur.volume, 0)

  const badgeCls = (kind) =>
    kind === 'pb'
      ? 'bg-black text-[#ffd60a]'
      : kind === 'reps'
        ? 'bg-white/70 text-[#0f7b3d]'
        : 'bg-white/70 text-[#1c1c1e]'

  const navBtn =
    'w-10 h-10 rounded-full bg-white border border-black/5 shadow-sm text-[#ff9500] text-xl font-bold disabled:opacity-30 flex items-center justify-center shrink-0'

  return (
    <Layout>
      <BackToBrowse />
      <h1 className="text-[34px] leading-tight font-extrabold tracking-tight text-[#1c1c1e] mb-4">トレーニングまとめ</h1>

      {/* SNS用シェアカード（背景は現在の背景テーマ） */}
      <div className="rounded-[24px] shadow-[0_14px_34px_rgba(30,20,40,0.16)] p-[22px] mb-2 text-[#1c1c1e]" style={{ background: theme.css }}>
        <div className="text-[11px] font-extrabold tracking-[0.22em] text-black/50">WORKOUT SUMMARY</div>
        <div className="flex items-baseline gap-2 mt-1 mb-4">
          <span className="text-[30px] font-extrabold leading-none">{monthDay}</span>
          <span className="text-[15px] font-bold text-black/60">{year}</span>
          <span className="text-xs font-bold text-black/50">{dow}曜日</span>
        </div>
        <div className="space-y-4">
          {dayEntries.map(({ session, cur, badges }) => (
            <div key={session.datetime}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-[17px] font-extrabold">{session.exercise}</span>
                {badges.map((b) => (
                  <span key={b.kind} className={`text-xs font-extrabold rounded-full px-2 py-0.5 ${badgeCls(b.kind)}`}>
                    {b.text}
                  </span>
                ))}
              </div>
              <div className="text-[15.5px] font-semibold text-black/75 mt-0.5">
                {setsLine(session)}
                <span className="text-black/45">（{cur.setsCount}セット）</span>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-5 pt-3 border-t-[1.5px] border-black/10 flex gap-8">
          <div>
            <div className="text-[11px] font-bold text-black/45">合計セット</div>
            <div className="text-[28px] font-extrabold leading-none">{dayTotalSets}</div>
          </div>
          <div>
            <div className="text-[11px] font-bold text-black/45">総回数</div>
            <div className="text-[28px] font-extrabold leading-none">{dayTotalReps}</div>
          </div>
        </div>
      </div>
      <p className="text-xs text-slate-400 mb-3">スクリーンショットを撮ってSNSに貼る想定のまとめ画面です</p>

      {/* 記録確認用の詳細（日付ナビはこのカードの中） */}
      <div className="bg-white rounded-[20px] shadow-sm border border-black/5 p-4 mb-3">
        <Cat color="#ff9500">その日のトレーニング</Cat>
        <div className="flex items-center justify-between mb-1">
          <button
            onClick={() => setDayIdx((v) => Math.min(v + 1, model.days.length - 1))}
            disabled={dayPos <= 0}
            className={navBtn}
            aria-label="前のトレーニング日"
          >
            ‹
          </button>
          <div className="text-[17px] font-extrabold">{dateLabel}</div>
          <button
            onClick={() => setDayIdx((v) => Math.max(v - 1, 0))}
            disabled={dayIdx <= 0}
            className={navBtn}
            aria-label="次のトレーニング日"
          >
            ›
          </button>
        </div>
        <div>
          {dayEntries.map(({ session, prev, cur }, i) => {
            const prevStats = prev ? sessionStats(prev) : null
            const repsDiff = prevStats ? cur.totalReps - prevStats.totalReps : null
            return (
              <div key={session.datetime} className={`py-3 ${i < dayEntries.length - 1 ? 'border-b border-black/5' : ''}`}>
                <div className="flex items-baseline gap-2">
                  <span className="text-base font-extrabold">{session.exercise}</span>
                  <span className="text-[13px] font-bold text-[#ff9500]">最大 {cur.maxWeight}kg</span>
                  <span className="ml-auto text-[13px] text-slate-400">{cur.volume.toLocaleString()}kg</span>
                </div>
                <div className="text-sm leading-[1.8] text-slate-600">{setsLine(session)}</div>
                {prevStats ? (
                  <div
                    className={`text-[13px] font-semibold ${
                      repsDiff > 0 ? 'text-[#248a3d]' : repsDiff < 0 ? 'text-[#d70015]' : 'text-slate-400'
                    }`}
                  >
                    {repsDiff > 0 && `総回数 ▲ +${repsDiff}回`}
                    {repsDiff < 0 && `総回数 ▼ ${repsDiff}回`}
                    {repsDiff === 0 && '総回数 ±0回（前回と同じ）'}
                  </div>
                ) : (
                  <div className="text-[13px] text-slate-400">前回記録なし</div>
                )}
              </div>
            )
          })}
        </div>
        <div className="flex flex-wrap gap-x-[18px] gap-y-2 border-t border-black/5 pt-3 mt-1">
          {[
            ['種目数', `${dayEntries.length}種目`],
            ['合計セット数', `${dayTotalSets}セット`],
            ['合計ボリューム', `${dayVolume.toLocaleString()}kg`],
            ['総回数', `${dayTotalReps}回`],
          ].map(([label, v]) => (
            <div key={label}>
              <div className="text-[19px] font-extrabold leading-tight">{v}</div>
              <div className="text-xs text-slate-400">{label}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {[
          ['トレーニング日数', `${model.days.length}日`],
          ['記録数', `${model.totalRecords}件`],
          ['累計セット', `${model.totalSetsAll}`],
        ].map(([label, v]) => (
          <div key={label} className="bg-white rounded-[20px] shadow-sm border border-black/5 p-4">
            <div className="text-xs text-slate-400">{label}</div>
            <div className="text-2xl font-extrabold">{v}</div>
          </div>
        ))}
      </div>
    </Layout>
  )
}
