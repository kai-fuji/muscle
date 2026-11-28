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

const CARD_FONT = '-apple-system, "Hiragino Kaku Gothic ProN", "Hiragino Sans", sans-serif'

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

// CSSのグラデーション文字列をトップレベルのカンマで分割する
function splitTopLevel(s) {
  const parts = []
  let depth = 0
  let cur = ''
  for (const ch of s) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) {
      parts.push(cur.trim())
      cur = ''
    } else {
      cur += ch
    }
  }
  if (cur.trim()) parts.push(cur.trim())
  return parts
}

function parseStops(s) {
  const out = []
  const re = /(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))\s*([\d.]+%)?/g
  let m
  while ((m = re.exec(s))) {
    out.push({ color: m[1], pos: m[2] ? parseFloat(m[2]) / 100 : null })
  }
  if (out.length && out[0].pos == null) out[0].pos = 0
  if (out.length > 1 && out[out.length - 1].pos == null) out[out.length - 1].pos = 1
  return out
}

// テーマのCSSグラデーション（radial×2＋linear）を canvas に再現する
function drawBackground(ctx, css, W, H) {
  const layers = splitTopLevel(css)
  for (const layer of [...layers].reverse()) {
    if (layer.startsWith('linear-gradient')) {
      const parts = splitTopLevel(layer.slice('linear-gradient('.length, -1))
      let angle = 180
      let stopParts = parts
      const am = parts[0].match(/^(-?[\d.]+)deg$/)
      if (am) {
        angle = parseFloat(am[1])
        stopParts = parts.slice(1)
      }
      const stops = parseStops(stopParts.join(','))
      if (!stops.length) continue
      const rad = (angle * Math.PI) / 180
      const dx = Math.sin(rad)
      const dy = -Math.cos(rad)
      const half = (Math.abs(W * dx) + Math.abs(H * dy)) / 2
      const g = ctx.createLinearGradient(W / 2 - dx * half, H / 2 - dy * half, W / 2 + dx * half, H / 2 + dy * half)
      for (const st of stops) g.addColorStop(Math.min(1, Math.max(0, st.pos ?? 0)), st.color)
      ctx.fillStyle = g
      ctx.fillRect(0, 0, W, H)
    } else if (layer.startsWith('radial-gradient')) {
      const parts = splitTopLevel(layer.slice('radial-gradient('.length, -1))
      const hm = parts[0].match(/^([\d.]+)px\s+[\d.]+px\s+at\s+([\d.]+)%\s+(-?[\d.]+)px$/)
      if (!hm) continue
      const stops = parseStops(parts.slice(1).join(','))
      if (!stops.length) continue
      const g = ctx.createRadialGradient((parseFloat(hm[2]) / 100) * W, parseFloat(hm[3]), 0, (parseFloat(hm[2]) / 100) * W, parseFloat(hm[3]), parseFloat(hm[1]))
      for (const st of stops) g.addColorStop(Math.min(1, Math.max(0, st.pos ?? 0)), st.color)
      ctx.fillStyle = g
      ctx.fillRect(0, 0, W, H)
    }
  }
}

// 複数スタイルのテキストを文字単位で折り返す
function wrapRuns(ctx, runs, maxWidth) {
  const lines = []
  let line = []
  let width = 0
  const push = () => {
    if (line.length) lines.push(line)
    line = []
    width = 0
  }
  for (const run of runs) {
    ctx.font = run.font
    for (const ch of run.text) {
      const w = ctx.measureText(ch).width
      if (width + w > maxWidth && line.length) push()
      const last = line[line.length - 1]
      if (last && last.font === run.font && last.color === run.color) last.text += ch
      else line.push({ text: ch, font: run.font, color: run.color })
      width += w
    }
  }
  push()
  return lines
}

function drawRuns(ctx, lines, x, y, lineHeight) {
  let cy = y
  for (const line of lines) {
    let cx = x
    for (const seg of line) {
      ctx.font = seg.font
      ctx.fillStyle = seg.color
      ctx.fillText(seg.text, cx, cy)
      cx += ctx.measureText(seg.text).width
    }
    cy += lineHeight
  }
}

// シェアカードを canvas に描いて返す（論理幅360px・3倍解像度）
function renderShareCard({ themeCss, monthDay, year, dow, entries, totalSets, totalReps }) {
  const S = 3
  const W = 360
  const PAD = 22
  const maxW = W - PAD * 2
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  const F = {
    header: `800 11px ${CARD_FONT}`,
    date: `800 30px ${CARD_FONT}`,
    year: `700 15px ${CARD_FONT}`,
    dow: `700 12px ${CARD_FONT}`,
    name: `800 17px ${CARD_FONT}`,
    badge: `800 12px ${CARD_FONT}`,
    sets: `600 15.5px ${CARD_FONT}`,
    statLabel: `700 11px ${CARD_FONT}`,
    statNum: `800 28px ${CARD_FONT}`,
  }

  function layout(draw) {
    ctx.textBaseline = 'alphabetic'
    let y = PAD
    if (draw) {
      ctx.font = F.header
      ctx.fillStyle = 'rgba(0,0,0,0.5)'
      try { ctx.letterSpacing = '2.4px' } catch {}
      ctx.fillText('WORKOUT SUMMARY', PAD, y + 11)
      try { ctx.letterSpacing = '0px' } catch {}
    }
    y += 15
    const dateBaseline = y + 30
    if (draw) {
      let x = PAD
      ctx.font = F.date
      ctx.fillStyle = '#1c1c1e'
      ctx.fillText(monthDay, x, dateBaseline)
      x += ctx.measureText(monthDay).width + 8
      ctx.font = F.year
      ctx.fillStyle = 'rgba(0,0,0,0.6)'
      ctx.fillText(year, x, dateBaseline)
      x += ctx.measureText(year).width + 8
      ctx.font = F.dow
      ctx.fillStyle = 'rgba(0,0,0,0.5)'
      ctx.fillText(`${dow}曜日`, x, dateBaseline)
    }
    y = dateBaseline + 16
    entries.forEach((e, idx) => {
      let x = PAD
      let lineY = y + 17
      ctx.font = F.name
      const nameW = ctx.measureText(e.name).width
      if (draw) {
        ctx.fillStyle = '#1c1c1e'
        ctx.fillText(e.name, x, lineY)
      }
      x += nameW
      for (const b of e.badges) {
        ctx.font = F.badge
        const bw = ctx.measureText(b.text).width + 16
        if (x + 8 + bw > W - PAD && x > PAD) {
          x = PAD
          lineY += 24
        } else if (x > PAD) {
          x += 8
        }
        if (draw) {
          ctx.fillStyle = b.kind === 'pb' ? '#000000' : 'rgba(255,255,255,0.7)'
          roundRectPath(ctx, x, lineY - 15, bw, 20, 10)
          ctx.fill()
          ctx.font = F.badge
          ctx.fillStyle = b.kind === 'pb' ? '#ffd60a' : b.kind === 'reps' ? '#0f7b3d' : '#1c1c1e'
          ctx.fillText(b.text, x + 8, lineY - 1)
        }
        x += bw
      }
      y = lineY + 2
      const runs = [
        { text: e.setsText, font: F.sets, color: 'rgba(0,0,0,0.75)' },
        { text: `（${e.setsCount}セット）`, font: F.sets, color: 'rgba(0,0,0,0.45)' },
      ]
      const lines = wrapRuns(ctx, runs, maxW)
      if (draw) drawRuns(ctx, lines, PAD, y + 15.5, 22)
      y += lines.length * 22
      if (idx < entries.length - 1) y += 16
    })
    y += 20
    if (draw) {
      ctx.strokeStyle = 'rgba(0,0,0,0.1)'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(PAD, y)
      ctx.lineTo(W - PAD, y)
      ctx.stroke()
    }
    y += 12
    const labelY = y + 11
    const numY = labelY + 30
    if (draw) {
      ctx.font = F.statLabel
      ctx.fillStyle = 'rgba(0,0,0,0.45)'
      ctx.fillText('合計セット', PAD, labelY)
      ctx.fillText('総回数', PAD + 110, labelY)
      ctx.font = F.statNum
      ctx.fillStyle = '#1c1c1e'
      ctx.fillText(String(totalSets), PAD, numY)
      ctx.fillText(String(totalReps), PAD + 110, numY)
    }
    return numY + PAD
  }

  const H = layout(false)
  canvas.width = W * S
  canvas.height = Math.ceil(H) * S
  ctx.scale(S, S)
  roundRectPath(ctx, 0, 0, W, H, 24)
  ctx.save()
  ctx.clip()
  drawBackground(ctx, themeCss, W, H)
  ctx.restore()
  layout(true)
  return canvas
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
  const [shareImg, setShareImg] = useState(null)
  const [making, setMaking] = useState(false)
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

  function makeImage() {
    setMaking(true)
    requestAnimationFrame(() => {
      try {
        const canvas = renderShareCard({
          themeCss: theme.css,
          monthDay,
          year,
          dow,
          entries: dayEntries.map(({ session, cur, badges }) => ({
            name: session.exercise,
            setsText: setsLine(session),
            setsCount: cur.setsCount,
            badges,
          })),
          totalSets: dayTotalSets,
          totalReps: dayTotalReps,
        })
        canvas.toBlob((blob) => {
          setMaking(false)
          if (blob) setShareImg({ url: URL.createObjectURL(blob), blob })
        }, 'image/png')
      } catch {
        setMaking(false)
      }
    })
  }

  async function shareImage() {
    if (!shareImg) return
    const file = new File([shareImg.blob], `workout-${day.date}.png`, { type: 'image/png' })
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] })
      } catch {}
    }
  }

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
      <button
        onClick={makeImage}
        disabled={making}
        className="w-full text-white font-bold rounded-2xl py-3 mb-2 shadow-sm disabled:opacity-50"
        style={{ background: '#ff9500' }}
      >
        {making ? '画像を作成中…' : '画像で保存・共有する'}
      </button>
      <p className="text-xs text-slate-400 mb-3">上のカードを画像（PNG）にします。スクショを撮らなくて大丈夫です。</p>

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

      {/* 生成したシェア画像のプレビュー＆保存・共有 */}
      {shareImg && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => setShareImg(null)}>
          <div className="bg-white rounded-[22px] p-4 w-full max-w-md max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="font-extrabold mb-2">シェア画像</div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={shareImg.url} alt="トレーニングまとめ画像" className="w-full rounded-[16px] border border-black/5" />
            <button onClick={shareImage} className="w-full mt-3 text-white font-bold rounded-2xl py-3" style={{ background: '#ff9500' }}>
              共有する（SNS投稿・画像保存）
            </button>
            <a
              href={shareImg.url}
              download={`workout-${day.date}.png`}
              className="block w-full mt-2 text-center font-bold rounded-2xl py-3 border border-black/10"
            >
              ダウンロード
            </a>
            <p className="text-xs text-slate-400 mt-2">うまく保存できないときは、画像を長押ししても保存できます。</p>
            <button onClick={() => setShareImg(null)} className="w-full mt-1 text-slate-400 font-bold rounded-2xl py-2">
              閉じる
            </button>
          </div>
        </div>
      )}
    </Layout>
  )
}
