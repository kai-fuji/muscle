import { useEffect, useMemo, useState} from 'react'
import Layout from '../components/Layout'
import BackToBrowse from '../components/BackToBrowse'
import Cat from '../components/Cat'
import { api, todayStr} from '../lib/client'

// AI解析（v1 ai-report の構成をプレビュー確定仕様で移植）
// - 期間チップ（直近7日/30日/90日/全期間）と解析タイプチップで切り替え
// - データ選択: 基本（体重・体脂肪／栄養）はチェックボックス、トレーニングは種目ごと、
// InBodyは項目ごと（部位別含む）に選択でき、それぞれ全選択/全解除つき
// - プロンプトは選択に応じてライブ生成され、文字数を表示。コピーボタンは常時表示

const ACCENT = '#32ade6'

const PERIODS = [
{ days: 7, label: '直近7日'},
{ days: 30, label: '直近30日'},
{ days: 90, label: '直近90日'},
{ days: 0, label: '全期間'},
]

const TYPE_HEADS = {
'総合':
'あなたは筋トレと栄養の専門コーチです。以下の記録データをもとに、体重・体脂肪の変化、栄養摂取、トレーニング内容を総合的に解析し、良かった点・改善点・次に取るべき具体的なアクションを提案してください。',
'リーンバルク評価':
'あなたは筋トレと栄養の専門コーチです。以下の記録データをもとに、脂肪を付けずに筋肉を増やす「リーンバルク」が成立しているか評価してください。除脂肪体重の変化、カロリー収支の過不足、たんぱく質摂取量の観点から、具体的なアドバイスをください。',
'体重・体脂肪の経過評価':
'あなたは筋トレと栄養の専門コーチです。以下の記録データをもとに、体重と体脂肪率（体脂肪量）の経過を評価してください。変化のペースが適切か、筋肉量を維持できているかを中心に、具体的なアドバイスをください。',
'栄養バランス評価':
'あなたは栄養管理の専門家です。以下の記録データをもとに、摂取カロリーとPFCバランスを評価し、目標に向けた具体的な改善案を提案してください。',
'トレーニング内容評価':
'あなたは筋トレの専門コーチです。以下のトレーニング記録をもとに、各種目の重量・回数・ボリュームの伸びと漸進性過負荷の進み具合を評価し、次のステップを具体的に提案してください。',
'データのみ': '',
}
const TYPES = Object.keys(TYPE_HEADS)

function segText(r, kind) {
const parts = [
['右腕', r[`right_arm_${kind}`]],
['左腕', r[`left_arm_${kind}`]],
['体幹', r[`trunk_${kind}`]],
['右脚', r[`right_leg_${kind}`]],
['左脚', r[`left_leg_${kind}`]],
]
if (parts.every(([, v]) => v == null)) return '—'
return parts.map(([label, v]) => `${label}${v?? '—'}`).join(' / ') + ' kg'
}

const IB_FIELDS = [
{ k: 'weight', label: '体重', fmt: (r) => (r.weight!= null? `${r.weight}kg`: '—')},
{ k: 'fatpct', label: '体脂肪率', fmt: (r) => (r.body_fat_percentage!= null? `${r.body_fat_percentage}%`: '—')},
{ k: 'smm', label: '骨格筋量', fmt: (r) => (r.skeletal_muscle_mass!= null? `${r.skeletal_muscle_mass}kg`: '—')},
{ k: 'fatmass', label: '体脂肪量', fmt: (r) => (r.body_fat_mass!= null? `${r.body_fat_mass}kg`: '—')},
{ k: 'muscle', label: '筋肉量', fmt: (r) => (r.muscle_mass!= null? `${r.muscle_mass}kg`: '—')},
{ k: 'bmr', label: '基礎代謝', fmt: (r) => (r.basal_metabolic_rate!= null? `${r.basal_metabolic_rate}kcal`: '—')},
{ k: 'score', label: 'InBody点数', fmt: (r) => (r.inbody_score!= null? `${r.inbody_score}点`: '—')},
{ k: 'segM', label: '部位別 筋肉量', fmt: (r) => segText(r, 'muscle')},
{ k: 'segF', label: '部位別 体脂肪量', fmt: (r) => segText(r, 'fat')},
]

// 小数1桁に丸めて、末尾の.0 は落として表示する
function num(v) {
if (v == null || Number.isNaN(v)) return '—'
const n = Math.round(v * 10) / 10
return String(n)
}

function intervalText(v) {
return v > 0? `インターバル ${v}秒`: 'インターバルなし'
}

export default function AiReport() {
const [data, setData] = useState({ body: [], nutrition: [], training: [], inbody: [] })
const [period, setPeriod] = useState(30)
const [type, setType] = useState('総合')
const [includeBody, setIncludeBody] = useState(true)
const [includeNutrition, setIncludeNutrition] = useState(true)
const [selExercises, setSelExercises] = useState(null) // null = 未初期化（ロード後に全選択）
const [selIb, setSelIb] = useState(() => new Set(IB_FIELDS.map((f) => f.k)))
const [message, setMessage] = useState('')

useEffect(() => {
// データは種類ごとに分けて読み込む（1種類が遅くても他は先に表示される）
;(async () => {
const b = await api('/api/body-data')
if (b.ok) {
const body = await b.json()
setData((prev) => ({ ...prev, body }))
}
})()
;(async () => {
const n = await api('/api/nutrition')
if (n.ok) {
const nutritionRaw = await n.json()
// 栄養は日ごとに集計（複数行ある日にも対応）
const byDay = new Map()
for (const r of nutritionRaw) {
const cur = byDay.get(r.date) || { date: r.date, calories: 0, protein: 0, fat: 0, carbs: 0 }
cur.calories += r.calories || 0
cur.protein += r.protein || 0
cur.fat += r.fat || 0
cur.carbs += r.carbs || 0
byDay.set(r.date, cur)
}
setData((prev) => ({ ...prev, nutrition: [...byDay.values()] }))
}
})()
;(async () => {
const t = await api('/api/training')
if (t.ok) {
const training = await t.json()
setData((prev) => ({ ...prev, training }))
}
})()
;(async () => {
const ib = await api('/api/inbody')
if (ib.ok) {
const inbody = await ib.json()
setData((prev) => ({ ...prev, inbody }))
}
})()
}, [])

// トレーニングが届いたら種目を全選択で初期化する
useEffect(() => {
if (selExercises === null && data.training.length) {
setSelExercises(new Set([...new Set(data.training.map((s) => s.exercise))].sort()))
}
// eslint-disable-next-line react-hooks/exhaustive-deps
}, [data.training])

const today = todayStr()

const inPeriod = (dateStr) => {
if (!period) return true
const d = new Date(`${dateStr}T00:00:00`)
const end = new Date(`${today}T00:00:00`)
return (end - d) / 86400000 < period
}

const exerciseNames = useMemo(() => {
if (!data) return []
return [...new Set(data.training.map((s) => s.exercise))].sort()
}, [data])

const exerciseCounts = useMemo(() => {
const map = new Map()
if (data) {
for (const s of data.training) map.set(s.exercise, (map.get(s.exercise) || 0) + 1)
}
return map
}, [data])

const bodyCount = useMemo(
() => (data? data.body.filter((r) => inPeriod(r.date)).length: 0),
// eslint-disable-next-line react-hooks/exhaustive-deps
[data, period]
)
const nutritionCount = useMemo(
() => (data? data.nutrition.filter((r) => inPeriod(r.date)).length: 0),
// eslint-disable-next-line react-hooks/exhaustive-deps
[data, period]
)

const prompt = useMemo(() => {
if (!data) return ''
const parts = []
const head = TYPE_HEADS[type] || ''
if (head) parts.push(head)
parts.push(`対象期間: ${period? `直近${period}日（〜${today}）`: `全期間（〜${today}）`}`)

if (includeBody) {
const rows = data.body.filter((r) => inPeriod(r.date)).sort((a, b) => (a.date < b.date? -1: 1))
parts.push('', `（${rows.length}件）`)
if (rows.length) {
for (const r of rows) {
parts.push(`${r.date}: 体重 ${r.weight}kg / 体脂肪率 ${r.body_fat_percentage?? '—'}%`)
}
} else {
parts.push('（期間内にデータなし）')
}
}

if (includeNutrition) {
const rows = data.nutrition.filter((r) => inPeriod(r.date)).sort((a, b) => (a.date < b.date? -1: 1))
parts.push('', `（${rows.length}日分）`)
if (rows.length) {
const avg = (k) => num(rows.reduce((s, r) => s + (r[k] || 0), 0) / rows.length)
parts.push(`期間平均: ${avg('calories')}kcal / P${avg('protein')}g / F${avg('fat')}g / C${avg('carbs')}g`)
for (const r of rows) {
parts.push(`${r.date}: ${Math.round(r.calories)}kcal P${num(r.protein)} F${num(r.fat)} C${num(r.carbs)}`)
}
} else {
parts.push('（期間内にデータなし）')
}
}

const selNames = exerciseNames.filter((n) => selExercises && selExercises.has(n))
if (selNames.length) {
const rows = data.training
.filter((s) => selExercises.has(s.exercise) && inPeriod(s.date))
.sort((a, b) => (a.datetime < b.datetime? -1: 1))
parts.push('', `（対象種目: ${selNames.join('、')} / ${rows.length}件）`)
if (rows.length) {
for (const s of rows) {
const sets = (Array.isArray(s.sets)? s.sets: [])
.map((x) => `${x.weight}kg×${x.reps}回（ネガ${x.negative?? 3}秒）`)
.join('、')
parts.push(`${s.date}: ${s.exercise} ${sets} / ${intervalText(s.interval_seconds || 0)}`)
}
} else {
parts.push('（期間内にデータなし）')
}
}

const ibFields = IB_FIELDS.filter((f) => selIb.has(f.k))
if (ibFields.length) {
const rows = data.inbody.filter((r) => inPeriod(r.date)).sort((a, b) => (a.date < b.date? -1: 1))
parts.push('', `（対象項目: ${ibFields.map((f) => f.label).join('、')}）`)
if (rows.length) {
for (const r of rows) {
parts.push(`${r.date}: ${ibFields.map((f) => `${f.label} ${f.fmt(r)}`).join(' / ')}`)
}
} else {
parts.push('（期間内にデータなし）')
}
}

if (type === 'データのみ' && parts.length <= 1) {
parts.push('（含めるデータが選択されていません）')
}
return parts.join('\n')
// eslint-disable-next-line react-hooks/exhaustive-deps
}, [data, period, type, includeBody, includeNutrition, selExercises, selIb, exerciseNames])

async function copy() {
try {
await navigator.clipboard.writeText(prompt)
setMessage('コピーしました。ChatGPTやClaudeに貼って使ってください')
} catch {
setMessage('コピーに失敗しました。テキストを長押しで選択してください')
}
}

const toggleSet = (setter) => (key) =>
setter((prev) => {
const next = new Set(prev || [])
if (next.has(key)) next.delete(key)
else next.add(key)
return next
})

const chipCls = (active) =>
`rounded-full px-3.5 py-2 text-sm font-semibold ${active? 'text-white shadow-sm': 'bg-[#f2f2f7] text-slate-600'}`
const chipStyle = (active) => (active? { background: ACCENT}: undefined)
const cardCls = 'bg-white rounded-[20px] shadow-sm border border-black/5 p-4 mb-3'
const miniBtnCls = 'text-xs font-semibold text-[#32ade6] bg-[#f2f2f7] rounded-lg px-2.5 py-1'

return (
<Layout>
      <BackToBrowse />
<h1 className="text-[34px] leading-tight font-extrabold tracking-tight text-[#1c1c1e] mb-4">AI解析</h1>
<div className={cardCls}>
<Cat color="#32ade6">AI解析レポート</Cat>

<div className="text-[13px] text-slate-500 font-bold mb-1.5">データ期間</div>
<div className="flex flex-wrap gap-1.5 mb-4">
{PERIODS.map((p) => (
<button key={p.label} onClick={() => setPeriod(p.days)} className={chipCls(period === p.days)} style={chipStyle(period === p.days)}>
{p.label}
</button>
))}
</div>

<div className="text-[13px] text-slate-500 font-bold mb-1.5">分析タイプ</div>
<div className="flex flex-wrap gap-1.5">
{TYPES.map((t) => (
<button key={t} onClick={() => setType(t)} className={chipCls(type === t)} style={chipStyle(type === t)}>
{t}
</button>
))}
</div>
</div>

<div className={cardCls}>
<Cat color="#32ade6">プロンプトに含めるデータ</Cat>

<div className="text-[13px] text-slate-500 font-bold mb-1">基本データ</div>
<label className="flex items-center gap-2 py-2.5 min-h-[44px] text-sm cursor-pointer">
<input
type="checkbox"
className="w-5 h-5"
style={{ accentColor: ACCENT}}
checked={includeBody}
onChange={(e) => setIncludeBody(e.target.checked)}
/>
<span className="font-semibold">体重・体脂肪</span>
<span className="ml-auto text-xs text-slate-400">{bodyCount}件</span>
</label>
<label className="flex items-center gap-2 py-2.5 min-h-[44px] text-sm cursor-pointer">
<input
type="checkbox"
className="w-5 h-5"
style={{ accentColor: ACCENT}}
checked={includeNutrition}
onChange={(e) => setIncludeNutrition(e.target.checked)}
/>
<span className="font-semibold">栄養（カロリー・PFC）</span>
<span className="ml-auto text-xs text-slate-400">{nutritionCount}日分</span>
</label>

<div className="flex items-center justify-between mt-4 mb-1">
<span className="text-[13px] text-slate-500 font-bold">トレーニング（種目ごと）</span>
<span className="flex gap-1.5">
<button className={miniBtnCls} onClick={() => setSelExercises(new Set(exerciseNames))}>全選択</button>
<button className={miniBtnCls} onClick={() => setSelExercises(new Set())}>全解除</button>
</span>
</div>
{!data && <p className="text-sm text-slate-400 py-2">データを読み込み中…</p>}
{exerciseNames.map((name) => (
<label key={name} className="flex items-center gap-2 py-2.5 min-h-[44px] text-sm cursor-pointer">
<input
type="checkbox"
className="w-5 h-5 shrink-0"
style={{ accentColor: ACCENT}}
checked={!!selExercises && selExercises.has(name)}
onChange={() => toggleSet(setSelExercises)(name)}
/>
<span className="font-semibold truncate">{name}</span>
<span className="ml-auto text-xs text-slate-400 shrink-0">{exerciseCounts.get(name) || 0}件</span>
</label>
))}

<div className="flex items-center justify-between mt-4 mb-1">
<span className="text-[13px] text-slate-500 font-bold">InBody（項目ごと）</span>
<span className="flex gap-1.5">
<button className={miniBtnCls} onClick={() => setSelIb(new Set(IB_FIELDS.map((f) => f.k)))}>全選択</button>
<button className={miniBtnCls} onClick={() => setSelIb(new Set())}>全解除</button>
</span>
</div>
{IB_FIELDS.map((f) => (
<label key={f.k} className="flex items-center gap-2 py-2.5 min-h-[44px] text-sm cursor-pointer">
<input
type="checkbox"
className="w-5 h-5 shrink-0"
style={{ accentColor: ACCENT}}
checked={selIb.has(f.k)}
onChange={() => toggleSet(setSelIb)(f.k)}
/>
<span className="font-semibold">{f.label}</span>
</label>
))}
</div>

<div className={cardCls}>
<Cat color="#32ade6">プロンプト プレビュー（{prompt.length.toLocaleString()}文字）</Cat>
<textarea className="w-full bg-[#f2f2f7] rounded-xl p-3 text-xs font-mono min-h-[220px] outline-none" readOnly value={prompt} placeholder="データを読み込み中…" />
<button
onClick={copy}
className="w-full mt-2 bg-[#34c759] text-white font-semibold rounded-xl py-[11px]"
>
プロンプトをコピー
</button>
{message && <p className="text-sm text-[#248a3d] mt-2">{message}</p>}
</div>
</Layout>
)
}
